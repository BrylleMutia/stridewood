-- Recycling (#201): a player hands in spare cards for a little Wood. A spare is a whole card that
-- isn't placed in any city, beyond the copies always kept: one card, or every foil card if there
-- are more. So a collected item, a foil or anything built can never be recycled.

alter table public.rarities
  add column recycle_wood integer not null default 0 check (recycle_wood >= 0);
update public.rarities r
set recycle_wood = v.wood
from (values ('common', 2), ('uncommon', 5), ('rare', 10), ('epic', 30), ('legendary', 75)) as v (id, wood)
where r.id = v.id;

comment on column public.rarities.recycle_wood is
  'Wood paid for each spare card of this rarity that a player recycles.';

-- p_items: [{ item_id, cards, have }], where `have` is the inventory.quantity the phone last saw.
-- It makes a retry safe: the first call changes the quantity, so sending the same request again is
-- refused with stale_inventory instead of recycling (and paying) twice.
-- All or nothing. Returns { wood, balance, inventory: { item_id: quantity } }, wood in balance.
create function public.recycle_cards(p_items jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_valid boolean;
  v_stale boolean;
  v_short boolean;
  v_wood bigint;
  v_balance integer;
  v_inventory jsonb;
begin
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'bad_items' using errcode = 'P0001';
  end if;

  -- Checked as text (at most 9 digits), so the casts further down can't fail or overflow.
  select coalesce(
    bool_and(
      coalesce(jsonb_typeof(e.entry -> 'cards') = 'number' and e.entry ->> 'cards' ~ '^[1-9][0-9]{0,8}$', false)
      and coalesce(jsonb_typeof(e.entry -> 'have') = 'number' and e.entry ->> 'have' ~ '^(0|[1-9][0-9]{0,8})$', false)
      and exists (select 1 from public.items i where i.id = e.entry ->> 'item_id' and not i.foil_reward)
    ) and count(distinct e.entry ->> 'item_id') = count(*),
    false   -- an empty array
  ) into v_valid
  from jsonb_array_elements(p_items) as e (entry);
  if not v_valid then
    raise exception 'bad_items' using errcode = 'P0001';
  end if;

  -- Same lock order as place_item and buy_pack, so a spare can't be placed while it's recycled.
  perform 1 from public.profiles where id = v_uid for update;

  select bool_or(s.have <> s.owned),
         bool_or(s.cards > least(s.owned - s.placed, s.owned - greatest(1, s.foils) * s.tiles) / s.tiles),
         sum(s.cards::bigint * s.recycle_wood)
  into v_stale, v_short, v_wood
  from (
    select p.cards, p.have, i.tiles_per_card as tiles, r.recycle_wood,
           coalesce(inv.quantity, 0) as owned,
           coalesce(inv.foil_cards, 0) as foils,
           -- Shared pool: a copy placed in any of the player's cities is taken.
           (select count(*) from public.city_tiles t where t.user_id = v_uid and t.item_id = i.id) as placed
    from jsonb_to_recordset(p_items) as p (item_id text, cards integer, have integer)
    join public.items i on i.id = p.item_id
    join public.rarities r on r.id = i.rarity
    left join public.inventory inv on inv.user_id = v_uid and inv.item_id = i.id
  ) s;
  if v_stale then
    raise exception 'stale_inventory' using errcode = 'P0001';
  end if;
  if v_short then
    raise exception 'none_available' using errcode = 'P0001';
  end if;

  with taken as (
    update public.inventory inv
    set quantity = inv.quantity - p.cards * i.tiles_per_card
    from jsonb_to_recordset(p_items) as p (item_id text, cards integer)
    join public.items i on i.id = p.item_id
    where inv.user_id = v_uid and inv.item_id = p.item_id
    returning inv.item_id, inv.quantity
  )
  select jsonb_object_agg(taken.item_id, taken.quantity) into v_inventory from taken;

  update public.profiles set balance = balance + v_wood where id = v_uid returning balance into v_balance;

  return jsonb_build_object('wood', v_wood, 'balance', v_balance, 'inventory', v_inventory);
end;
$$;

revoke execute on function public.recycle_cards(jsonb) from public, anon;
grant execute on function public.recycle_cards(jsonb) to authenticated;
