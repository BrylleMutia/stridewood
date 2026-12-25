-- Feedback (#278): a player's message is saved here, and a job emails it to the owner through Brevo.
--
-- The saved row decides what still has to be sent, not pg_net: its queue is unlogged, so a crash
-- can lose a request, and answers disappear after 6 hours. One job does every try, the first too.
--
-- Brevo's free plan allows 300 emails a day in total, sign-in codes included, so feedback stops at
-- 50 a day: a flood of it must never keep players from signing in.
--
-- The Brevo API key exists only in Vault (`brevo_api_key`, added by the owner). Without it messages
-- are saved and wait.

-- ── Tables ────────────────────────────────────────────────────────────────────

-- Not exposed through the API (private schema); RLS and revokes as a second guard.
create table private.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('problem', 'idea', 'other')),
  message text not null check (char_length(message) between 1 and 2000),
  reply_email text check (char_length(reply_email) <= 254),
  info jsonb not null default '{}',
  created_at timestamptz not null default now(),

  attempts integer not null default 0,
  -- null once sent, or once every try failed.
  next_try_at timestamptz default now(),
  -- The pg_net request still waiting for its answer.
  request_id bigint,
  requested_at timestamptz,
  -- Brevo refuses a second email with the same key for 30 minutes.
  send_key uuid not null default gen_random_uuid(),
  -- The last try got no answer, so that email may have gone out.
  maybe_sent boolean not null default false,
  last_error text,
  sent_at timestamptz
);
create index feedback_user_created on private.feedback (user_id, created_at);
alter table private.feedback enable row level security;
revoke all on private.feedback from public, anon, authenticated;

-- Emails handed to Brevo per UTC day. Apart from the messages, because those go with the player's
-- account: deleting an account must not make room for more emails.
create table private.feedback_mail_days (
  day date primary key,
  emails integer not null default 0
);
alter table private.feedback_mail_days enable row level security;
revoke all on private.feedback_mail_days from public, anon, authenticated;

-- ── Saving a message ──────────────────────────────────────────────────────────

-- What the phone may tell about itself. Never steps, streak or level: the privacy page promises
-- that only Supabase gets step data.
create function private.feedback_info_keys()
returns table (key text, label text, max_length integer, pos integer)
language sql
immutable
set search_path = ''
as $$
  values
    ('app_version', 'App version', 40, 1),
    ('app_build', 'App build', 40, 2),
    ('os', 'System', 60, 3),
    ('phone', 'Phone', 80, 4),
    ('screen', 'Screen', 40, 5),
    ('font_scale', 'Font size', 20, 6),
    ('sync', 'Sync', 80, 7),
    ('step_sensor', 'Step sensor', 80, 8),
    ('notifications', 'Notifications', 40, 9),
    ('error', 'Error', 500, 10);
$$;
revoke all on function private.feedback_info_keys() from public, anon, authenticated;

-- Everything is checked before the insert: a failed table check would put the whole message in the
-- database's log. The same message again within an hour returns as if sent, so a phone that lost
-- the answer can ask again.
create function public.send_feedback(
  p_kind text,
  p_message text,
  p_reply_email text default null,
  p_info jsonb default '{}'
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_uid();
  v_message text := btrim(p_message, E' \t\r\n');
  v_email text := nullif(btrim(p_reply_email), '');
  v_info jsonb := coalesce(p_info, '{}');
begin
  if p_kind is null or p_kind not in ('problem', 'idea', 'other') then
    raise exception 'bad_kind' using errcode = 'P0001';
  end if;
  if v_message is null or char_length(v_message) not between 1 and 2000 then
    raise exception 'bad_message' using errcode = 'P0001';
  end if;
  if v_email is not null and (
    char_length(v_email) > 254
    or v_email ~ '[[:cntrl:]]'
    or v_email !~ '^[^\s@<>(),:;"]+@[^\s@<>(),:;"]+\.[^\s@<>(),:;".]+$'
  ) then
    raise exception 'bad_email' using errcode = 'P0001';
  end if;
  if jsonb_typeof(v_info) <> 'object' then
    raise exception 'bad_info' using errcode = 'P0001';
  end if;
  -- One line per value: a line break could imitate another line of the email.
  if exists (
    select 1
    from jsonb_each(v_info) as i (key, value)
    left join private.feedback_info_keys() k on k.key = i.key
    where k.key is null
      or jsonb_typeof(i.value) <> 'string'
      or char_length(i.value #>> '{}') not between 1 and k.max_length
      or (i.value #>> '{}') ~ '[[:cntrl:]\u0085\u2028\u2029]'
  ) then
    raise exception 'bad_info' using errcode = 'P0001';
  end if;

  -- The lock makes a double tap wait, so it finds the first message.
  perform 1 from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'profile_missing' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from private.feedback f
    where f.user_id = v_uid
      and f.created_at > now() - interval '1 hour'
      and f.kind = p_kind
      and f.message = v_message
      and f.reply_email is not distinct from v_email
  ) then
    return;
  end if;

  if (
    select count(*) from private.feedback f
    where f.user_id = v_uid and f.created_at > now() - interval '24 hours'
  ) >= 5 then
    raise exception 'too_many' using errcode = 'P0001';
  end if;

  insert into private.feedback (user_id, kind, message, reply_email, info)
  values (v_uid, p_kind, v_message, v_email, v_info);
end;
$$;
revoke execute on function public.send_feedback(text, text, text, jsonb) from public, anon;
grant execute on function public.send_feedback(text, text, text, jsonb) to authenticated;

-- ── The email ─────────────────────────────────────────────────────────────────

-- The body of Brevo's POST /v3/smtp/email. Plain text, with every line of the message quoted, so a
-- message can't imitate the facts under it. The id in the subject keeps mail apps from putting
-- different players in one thread.
create function private.feedback_email(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'sender', jsonb_build_object('name', 'Stridewood', 'email', 'no-reply@bryllemutia.online'),
    -- The contact address on the privacy page (docs/privacy/index.html): change both together.
    'to', jsonb_build_array(jsonb_build_object('email', 'bryllemutia3@gmail.com')),
    'subject', format('Stridewood feedback: %s (%s)', f.kind, left(f.id::text, 8)),
    'textContent', concat_ws(E'\n',
      '> ' || regexp_replace(f.message, '\r\n|[\n\r\v\f\u0085\u2028\u2029]', E'\n> ', 'g'),
      '',
      'Reply to: ' || coalesce(f.reply_email, 'no address given'),
      '',
      'FROM THE SERVER',
      'Player ID: ' || f.user_id,
      'Account: ' || case when u.is_anonymous then 'guest' else 'email' end,
      'Joined: ' || to_char(p.created_at at time zone 'utc', 'YYYY-MM-DD'),
      'Packs opened: ' || p.packs_opened,
      'Cities: ' || (select count(*) from public.cities c where c.user_id = f.user_id),
      'Written: ' || to_char(f.created_at at time zone 'utc', 'YYYY-MM-DD HH24:MI') || ' UTC',
      '',
      'FROM THE PHONE',
      coalesce(
        (select string_agg(k.label || ': ' || (f.info ->> k.key), E'\n' order by k.pos)
         from private.feedback_info_keys() k where f.info ? k.key),
        'nothing')
    ),
    'tags', jsonb_build_array('feedback'),
    'headers', jsonb_build_object('idempotencyKey', f.send_key)
  ) || case
    when f.reply_email is null then '{}'
    else jsonb_build_object('replyTo', jsonb_build_object('email', f.reply_email))
  end
  from private.feedback f
  join public.profiles p on p.id = f.user_id
  join auth.users u on u.id = f.user_id
  where f.id = p_id;
$$;
revoke all on function private.feedback_email(uuid) from public, anon, authenticated;

-- ── The every-minute job ──────────────────────────────────────────────────────

-- Reads Brevo's answers to earlier tries, then sends what is due. pg_net sends after this commits,
-- so an answer is read by a later run. Returns how many emails it handed over.
create function private.send_feedback_emails()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_tries constant integer := 6;
  c_per_day constant integer := 50;
  v_today constant date := (now() at time zone 'utc')::date;
  v_key text;
  v_used integer;
  v_count integer := 0;
  v_ok boolean;
  v_unanswered boolean;
  v_row record;
begin
  delete from private.feedback where created_at < now() - interval '30 days';
  delete from private.feedback_mail_days where day < v_today - 30;

  for v_row in
    select f.id, f.attempts, f.maybe_sent, r.status_code, r.content, r.error_msg
    from private.feedback f
    -- pg_net's ids start again after a crash, so an older answer can have the same one.
    left join net._http_response r on r.id = f.request_id and r.created >= f.requested_at
    where f.request_id is not null
      and (r.id is not null or f.requested_at < now() - interval '5 minutes')
    for update of f skip locked
  loop
    v_unanswered := v_row.status_code is null;
    -- messageId: a reused id can also belong to another job's request. A duplicate only means
    -- "already sent" when the try before it got no answer.
    v_ok := coalesce(
      (v_row.status_code in (201, 202) and v_row.content like '%messageId%')
      or (v_row.maybe_sent and v_row.status_code = 400
          and v_row.content ~ 'duplicate_(parameter|request)'),
      false);

    update private.feedback f
    set request_id = null,
        requested_at = null,
        sent_at = case when v_ok then now() end,
        next_try_at = case when not v_ok and v_row.attempts < c_tries then now() + case v_row.attempts
          when 1 then interval '5 minutes'
          when 2 then interval '15 minutes'
          when 3 then interval '2 hours'
          when 4 then interval '6 hours'
          else interval '24 hours'
        end end,
        maybe_sent = v_unanswered,
        -- Refused (server errors too): a new key, or the next try could look like a duplicate of
        -- an email that never went out. Getting one twice is better than losing it.
        send_key = case when v_ok or v_unanswered then f.send_key else gen_random_uuid() end,
        last_error = case
          when v_ok then null
          when v_unanswered then 'no answer: ' || coalesce(left(v_row.error_msg, 300), 'request lost')
          else v_row.status_code || ': ' || coalesce(left(v_row.content, 300), '')
        end
    where f.id = v_row.id;
  end loop;

  if not exists (select 1 from private.feedback f where f.next_try_at <= now()) then
    return 0;
  end if;
  select s.decrypted_secret into v_key from vault.decrypted_secrets s where s.name = 'brevo_api_key';
  if coalesce(v_key, '') = '' then
    return 0;
  end if;

  insert into private.feedback_mail_days (day) values (v_today) on conflict (day) do nothing;
  select d.emails into v_used from private.feedback_mail_days d where d.day = v_today for update;

  for v_row in
    select f.id from private.feedback f
    where f.next_try_at <= now()
    order by f.created_at
    limit greatest(0, c_per_day - v_used)
    for update skip locked
  loop
    update private.feedback f
    set request_id = net.http_post(
          url := 'https://api.brevo.com/v3/smtp/email',
          body := private.feedback_email(v_row.id),
          headers := jsonb_build_object('Content-Type', 'application/json', 'api-key', v_key),
          timeout_milliseconds := 30000
        ),
        requested_at = now(),
        next_try_at = null,
        attempts = f.attempts + 1
    where f.id = v_row.id;
    v_count := v_count + 1;
  end loop;

  update private.feedback_mail_days d set emails = d.emails + v_count where d.day = v_today;
  return v_count;
end;
$$;
revoke all on function private.send_feedback_emails() from public, anon, authenticated;

select cron.schedule('feedback-emails', '* * * * *', 'select private.send_feedback_emails()');
