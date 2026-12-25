-- Unused guests (#267): a guest who stopped playing can't be warned (there is no email) and nobody
-- else can delete the account, so a daily job deletes it after 12 months. Email accounts are never
-- deleted here. This migration only adds the functions; the job is scheduled in its own migration.

-- ── Deleting one player ───────────────────────────────────────────────────────

-- The one place that knows what goes with a player, for delete_account and the job. Takes an id,
-- so it must stay unreachable for players.
create function private.delete_player(p_uid uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  -- Same lock as every other game function, so a purchase or step sync in progress finishes first.
  perform 1 from public.profiles where id = p_uid for update;
  delete from auth.users where id = p_uid;
  -- News test sends to this player have no foreign key. Never null target_user instead: null
  -- means every player, so a scheduled test would go out to everyone. After the user, because
  -- the player's bell rows point at these and must be gone first.
  delete from private.news_broadcasts where target_user = p_uid;
end;
$$;
revoke all on function private.delete_player(uuid) from public, anon, authenticated;

create or replace function public.delete_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.delete_player(private.require_uid());
end;
$$;

-- ── Who is unused ─────────────────────────────────────────────────────────────

-- When a guest last used the app, or null for anyone the job must never delete: `null < cutoff`
-- is never true.
--
-- The phone renews its login when the app is opened online and the last renewal is about an hour
-- old, with or without steps. profiles.updated_at can't tell: opening the app doesn't change it,
-- and a migration that updates every profile does. Counted steps are a second sign, from our own
-- data, in case the login service ever stops writing its times.
create function private.guest_last_used(p_uid uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(
    u.created_at,
    u.last_sign_in_at,
    (select max(greatest(s.created_at, s.refreshed_at at time zone 'utc'))
     from auth.sessions s where s.user_id = u.id),
    (select (max(d.day) + 1)::timestamp at time zone 'utc'
     from public.daily_steps d where d.user_id = u.id and d.steps > 0)
  )
  from auth.users u
  where u.id = p_uid
    and u.is_anonymous
    and coalesce(u.email, '') = ''
    and coalesce(u.phone, '') = ''
    and not exists (select 1 from auth.identities i where i.user_id = u.id);
$$;
revoke all on function private.guest_last_used(uuid) from public, anon, authenticated;

-- ── The job ───────────────────────────────────────────────────────────────────

-- How many guests the job deleted per UTC day: the only trace it leaves, without player data.
create table private.guest_cleanup_days (
  day date primary key,
  deleted integer not null default 0
);
alter table private.guest_cleanup_days enable row level security;
revoke all on private.guest_cleanup_days from public, anon, authenticated;

-- Returns how many guests it deleted. No parameters on purpose: a wrong period can't be passed in.
-- The privacy page promises these 12 months: change both together.
create function private.delete_unused_guests()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c_cutoff constant timestamptz := now() - interval '12 months';
  -- There are no backups: a mistake must not empty the game before someone notices.
  c_per_day constant integer := 10;
  v_today constant date := (now() at time zone 'utc')::date;
  v_used integer;
  v_count integer := 0;
  v_uid uuid;
begin
  if not exists (select 1 from auth.users u where private.guest_last_used(u.id) < c_cutoff) then
    return 0;
  end if;

  -- The lock on today's row also keeps two runs apart.
  insert into private.guest_cleanup_days (day) values (v_today) on conflict (day) do nothing;
  select d.deleted into v_used from private.guest_cleanup_days d where d.day = v_today for update;

  for v_uid in
    select u.id from auth.users u
    where private.guest_last_used(u.id) < c_cutoff
    order by private.guest_last_used(u.id)
    limit greatest(0, c_per_day - v_used)
  loop
    -- Lock, then check again: the player may be opening the app or adding an email right now.
    perform 1 from public.profiles where id = v_uid for update;
    perform 1 from auth.users where id = v_uid for update;
    perform 1 from auth.sessions where user_id = v_uid for update;
    if private.guest_last_used(v_uid) < c_cutoff then
      perform private.delete_player(v_uid);
      v_count := v_count + 1;
    end if;
  end loop;

  update private.guest_cleanup_days d set deleted = d.deleted + v_count where d.day = v_today;
  return v_count;
end;
$$;
revoke all on function private.delete_unused_guests() from public, anon, authenticated;
