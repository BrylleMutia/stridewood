-- Signing in deletes the guest it replaces (#266): the phone calls this with the guest's own
-- token once the account's login is in place. Like delete_account it takes no player id and is
-- harmless to repeat, but it refuses an account with an email. The phone's own "guest" label
-- can be out of date: when two phones share a guest and one saves it to an email, the other's
-- token still works for up to an hour, and delete_account would delete the saved account.

create function public.delete_guest_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_guest boolean;
begin
  -- Same lock order as delete_account. The user row is locked too, so an email can't be
  -- added between the check and the deletion.
  perform 1 from public.profiles where id = v_uid for update;
  select u.is_anonymous into v_guest from auth.users u where u.id = v_uid for update;
  if found and not coalesce(v_guest, false) then
    raise exception 'not_guest';
  end if;
  perform public.delete_account();
end;
$$;

revoke execute on function public.delete_guest_account() from public, anon;
grant execute on function public.delete_guest_account() to authenticated;
