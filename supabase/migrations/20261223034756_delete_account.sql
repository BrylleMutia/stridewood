-- Account deletion (#213): a player, guest or email, permanently deletes their own account.
-- Takes no player id, so it can only ever delete the caller. Every player table hangs off
-- auth.users through profiles with `on delete cascade`, so that one row takes everything along.
-- Harmless to repeat: the phone may ask again when the first answer got lost.

create function public.delete_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
begin
  -- Same lock as every other game function, so a purchase or step sync in progress finishes first.
  perform 1 from public.profiles where id = v_uid for update;
  delete from auth.users where id = v_uid;
  -- News test sends to this player have no foreign key. Never null target_user instead: null
  -- means every player, so a scheduled test would go out to everyone. After the user, because
  -- the player's bell rows point at these and must be gone first.
  delete from private.news_broadcasts where target_user = v_uid;
end;
$$;

revoke execute on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;
