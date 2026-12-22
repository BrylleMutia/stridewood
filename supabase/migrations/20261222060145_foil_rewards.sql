-- Foils that matter (#183): every foil pays Wood, foils drop twice as often (20%), and the last
-- missing foil of a set grants 1,000 Wood and the set's exclusive building (CardSet.reward in the
-- app, #182). Owning that building is the proof of the grant, so there is no table of its own and
-- reset_progress, which deletes the inventory, resets it too.

alter table public.game_config
  alter column foil_chance set default 0.20,
  add column foil_set_wood integer not null default 1000 check (foil_set_wood >= 0);
update public.game_config set foil_chance = 0.20;

comment on column public.game_config.foil_set_wood is
  'Wood paid once per set when the player owns a foil of every normal item in it.';

alter table public.rarities
  add column foil_wood integer not null default 0 check (foil_wood >= 0);
update public.rarities r
set foil_wood = v.wood
from (values ('common', 10), ('uncommon', 20), ('rare', 40), ('epic', 100), ('legendary', 250)) as v (id, wood)
where r.id = v.id;

comment on column public.rarities.foil_wood is 'Wood paid for each foil card of this rarity, when it is pulled.';

alter table public.items add column foil_reward boolean not null default false;

comment on column public.items.foil_reward is
  'The set''s prize for a full foil set. Never in packs (private.roll_card) and not one of the foils to collect.';

-- One reward per set: grant_foil_set relies on it.
create unique index items_one_foil_reward on public.items (set_id) where foil_reward;

insert into public.items (id, set_id, name, rarity, kind, tiles_per_card, walkable, cells, foil_reward) values
  ('golden-carousel', 'cozy-downtown', 'Golden Carousel', 'legendary', 'building', 1, false,
   '[[0,0],[1,0],[0,1],[1,1]]', true),
  ('starlight-steamer', 'neon-harbor', 'Starlight Steamer', 'legendary', 'building', 1, false,
   '[[0,0],[1,0],[2,0],[0,1],[1,1],[2,1]]', true),
  ('lantern-lake', 'blossom-gardens', 'Lantern Lake', 'legendary', 'building', 1, false,
   '[[0,0],[1,0],[2,0],[0,1],[1,1],[2,1]]', true);

-- Same as before, except that it skips foil rewards.
create or replace function private.roll_card(p_set_id text, p_force_rarity text default null::text)
returns table (item_id text, rarity text, tier smallint, tiles smallint)
language plpgsql
set search_path = ''
as $$
declare
  v_roll numeric := random();
  v_rarity text := p_force_rarity;
  v_tier smallint;
begin
  if v_rarity is null then
    select w.id into v_rarity
    from (
      select r.id, r.tier, sum(r.weight) over (order by r.tier) as cumulative
      from public.rarities r
    ) w
    where w.cumulative > v_roll
    order by w.tier
    limit 1;
    if v_rarity is null then   -- floating-point slack at the very top
      select r.id into v_rarity from public.rarities r order by r.tier limit 1;
    end if;
  end if;

  select r.tier into v_tier from public.rarities r where r.id = v_rarity;

  loop
    return query
      select i.id, i.rarity, r.tier, i.tiles_per_card
      from public.items i
      join public.rarities r on r.id = i.rarity
      where i.set_id = p_set_id and r.tier = v_tier and not i.foil_reward
      order by random()
      limit 1;
    if found then
      return;
    end if;
    v_tier := v_tier - 1;
    if v_tier < 0 then
      raise exception 'set_has_no_items' using errcode = 'P0001';
    end if;
  end loop;
end;
$$;

-- Grants a set's prize when the player owns a foil of every normal item in it and doesn't have the
-- prize yet: one copy of the building, the Wood, and a notification (their record of it if the app
-- closed or the answer was lost). Returns { item_id, wood }, or null when there was nothing to grant.
create or replace function private.grant_foil_set(p_uid uuid, p_set_id text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_reward public.items;
  v_total integer;
  v_found integer;
  v_wood integer;
begin
  select * into v_reward from public.items i where i.set_id = p_set_id and i.foil_reward;
  if not found then
    return null;
  end if;

  select count(*), count(*) filter (where inv.foil_cards > 0) into v_total, v_found
  from public.items i
  left join public.inventory inv on inv.item_id = i.id and inv.user_id = p_uid
  where i.set_id = p_set_id and not i.foil_reward;
  if v_total = 0 or v_found < v_total then
    return null;
  end if;

  -- The inventory row is the record of the grant: only the call that inserts it pays.
  insert into public.inventory (user_id, item_id, quantity, foil_cards)
  values (p_uid, v_reward.id, v_reward.tiles_per_card, 0)
  on conflict (user_id, item_id) do nothing;
  if not found then
    return null;
  end if;

  select g.foil_set_wood into v_wood from public.game_config g;
  update public.profiles set balance = balance + v_wood where id = p_uid;

  insert into public.notifications (user_id, kind, title, body)
  select p_uid, 'foil_set', 'Foil set complete!',
         format('You found all %s %s foils. Your prize: %s, ready to place in your city, and %s Wood.',
                v_total, s.name, v_reward.name, to_char(v_wood, 'FM999,999,999'))
  from public.card_sets s
  where s.id = p_set_id;

  return jsonb_build_object('item_id', v_reward.id, 'wood', v_wood);
end;
$$;

revoke all on function private.grant_foil_set(uuid, text) from public, anon, authenticated;

create or replace function public.buy_pack(p_set_id text, p_force_legendary boolean default false, p_force_foil boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_cfg public.game_config;
  v_set public.card_sets;
  v_profile public.profiles;
  v_opening uuid;
  v_roll record;
  v_foil boolean;
  v_force text;
  v_balance integer;
  v_legendary_tier smallint;
  v_epic_tier smallint;
  v_since_legendary integer;
  v_since_epic integer;
  v_n integer;
  v_boost numeric := 0;
  v_hard boolean;
  v_floor boolean;
  v_best smallint := -1;
  v_guaranteed text;
  v_foil_wood integer;
  v_reward jsonb;
begin
  select * into v_cfg from public.game_config;
  select * into v_set from public.card_sets where id = p_set_id;
  if not found or not v_set.is_active then
    raise exception 'set_not_available' using errcode = 'P0001';
  end if;

  select * into v_profile from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'profile_missing' using errcode = 'P0001';
  end if;
  if v_profile.balance < v_set.price then
    raise exception 'insufficient_wood' using errcode = 'P0001';
  end if;

  -- Read after the profile lock, so two purchases at once can't both use the same counts.
  select pc.since_legendary, pc.since_epic into v_since_legendary, v_since_epic
  from private.pity_counts(v_uid, p_set_id) pc;
  select r.tier into v_legendary_tier from public.rarities r where r.id = 'legendary';
  select r.tier into v_epic_tier from public.rarities r where r.id = 'epic';

  -- n = this pack's number since the last Legendary. The counts are capped, so the guarantees
  -- use >= (an old player past the cap still gets them) and the boost stops growing at pity_hard.
  v_n := v_since_legendary + 1;
  if v_n >= v_cfg.pity_soft_start then
    v_boost := v_cfg.pity_soft_step * (least(v_n, v_cfg.pity_hard) - v_cfg.pity_soft_start + 1);
  end if;
  v_hard := v_n >= v_cfg.pity_hard;
  v_floor := v_since_epic + 1 >= v_cfg.epic_floor;

  insert into public.pack_openings (user_id, set_id, cost)
  values (v_uid, p_set_id, v_set.price)
  returning id into v_opening;

  for i in 1 .. v_cfg.cards_per_pack loop
    v_force := case when i = 1 and p_force_legendary and v_profile.is_tester then 'legendary' end;
    if v_force is null and i = v_cfg.cards_per_pack and v_hard and v_best < v_legendary_tier then
      v_force := 'legendary';
      v_guaranteed := 'legendary';
    elsif v_force is null and v_boost > 0 and random() < v_boost then
      v_force := 'legendary';
    end if;
    select * into v_roll from private.roll_card(p_set_id, v_force);

    -- The Epic floor lets the last card roll first, so it never takes away a Legendary.
    if i = v_cfg.cards_per_pack and v_floor and greatest(v_best, v_roll.tier) < v_epic_tier then
      select * into v_roll from private.roll_card(p_set_id, 'epic');
      v_guaranteed := 'epic';
    end if;
    v_best := greatest(v_best, v_roll.tier);

    v_foil := random() < v_cfg.foil_chance or (p_force_foil and v_profile.is_tester);

    -- Positions 100+ while rolling; renumbered by rarity below.
    insert into public.pack_cards (opening_id, position, item_id, rarity, foil)
    values (v_opening, 99 + i, v_roll.item_id, v_roll.rarity, v_foil);

    -- Path cards are bundles: one card adds several placeable tiles.
    insert into public.inventory (user_id, item_id, quantity, foil_cards)
    values (v_uid, v_roll.item_id, v_roll.tiles, v_foil::int)
    on conflict (user_id, item_id) do update
      set quantity = public.inventory.quantity + excluded.quantity,
          foil_cards = public.inventory.foil_cards + excluded.foil_cards;
  end loop;

  with ranked as (
    select pc.position as old_position,
           (row_number() over (order by r.tier, pc.position) - 1)::smallint as new_position
    from public.pack_cards pc
    join public.rarities r on r.id = pc.rarity
    where pc.opening_id = v_opening
  )
  update public.pack_cards pc
  set position = ranked.new_position
  from ranked
  where pc.opening_id = v_opening and pc.position = ranked.old_position;

  select coalesce(sum(r.foil_wood), 0) into v_foil_wood
  from public.pack_cards pc
  join public.rarities r on r.id = pc.rarity
  where pc.opening_id = v_opening and pc.foil;

  update public.profiles
  set balance = balance - v_set.price + v_foil_wood, packs_opened = packs_opened + 1
  where id = v_uid
  returning balance into v_balance;

  -- The profile is still locked, so two purchases at once can't both finish the set.
  v_reward := private.grant_foil_set(v_uid, p_set_id);
  v_balance := v_balance + coalesce((v_reward ->> 'wood')::integer, 0);

  return jsonb_build_object(
    'opening_id', v_opening,
    'set_id', p_set_id,
    'balance', v_balance,
    'cards', (
      select jsonb_agg(
        jsonb_build_object(
          'position', pc.position, 'item_id', pc.item_id, 'rarity', pc.rarity, 'foil', pc.foil,
          'foil_wood', case when pc.foil then r.foil_wood else 0 end
        )
        order by pc.position
      )
      from public.pack_cards pc
      join public.rarities r on r.id = pc.rarity
      where pc.opening_id = v_opening
    ),
    -- Counts after this pack; guaranteed names the guarantee that forced a card, if any.
    'pity', jsonb_build_object(
      'since_legendary', case when v_best >= v_legendary_tier then 0
                              else least(v_since_legendary + 1, v_cfg.pity_hard) end,
      'since_epic', case when v_best >= v_epic_tier then 0
                         else least(v_since_epic + 1, v_cfg.epic_floor) end,
      'guaranteed', v_guaranteed
    ),
    -- What the foils paid, and the prize when this pack finished the foil set. Both are in balance.
    'foil', jsonb_build_object('wood', v_foil_wood, 'set_reward', v_reward)
  );
end;
$$;

-- Players who already own every foil of a set get its prize now. Foils pulled before this pay no Wood.
select private.grant_foil_set(p.id, s.id)
from public.profiles p
cross join public.card_sets s;
