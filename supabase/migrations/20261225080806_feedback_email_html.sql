-- Feedback emails keep the message exactly as written (#291).
--
-- Brevo reads textContent as HTML. A typed "<br/>" became a real line break, so a message could
-- leave its quoted lines and imitate the facts under it, and "&amp;" arrived as "&". The same lines
-- now go out as HTML with every special character escaped. Read by scripts/feedback-sheet.

create or replace function private.feedback_email(p_id uuid)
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
    -- Escaped after joining, so no line can be forgotten. "{" because Brevo fills in {{ placeholders }}.
    'htmlContent', '<html><body>' || replace(replace(replace(replace(replace(concat_ws(E'\n',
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
    ), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '{', '&#123;'), E'\n', '<br>') || '</body></html>',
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
