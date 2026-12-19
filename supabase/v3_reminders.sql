create table if not exists reminders (
  id bigint generated always as identity primary key,
  device_id text not null,
  cell text not null,
  area_name text not null default '',
  push jsonb,
  email text,
  sent int not null default 0,
  last_sent timestamptz,
  done boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists reminders_active on reminders (device_id, cell) where done = false;
alter table reminders enable row level security;
grant insert on reminders to anon, authenticated;
drop policy if exists reminders_add on reminders;
create policy reminders_add on reminders for insert with check (
  char_length(device_id) = 64 and char_length(cell) <= 30 and char_length(area_name) <= 100
  and (push is not null or email is not null)
  and (email is null or (position('@' in email) > 1 and char_length(email) <= 200))
  and done = false and sent = 0
);

create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('bb-reminders', '*/5 * * * *', 'select net.http_post(url := ''https://incinbcjhoyjesuhjmyx.supabase.co/functions/v1/reminders'', headers := ''{"Content-Type":"application/json","x-cron-key":"2c585d4ca8f04330a00a20a60960c45b910f4c22ff174e07bd8c75fe82c7bd20"}''::jsonb, body := ''{}''::jsonb)');

select 'ok' as done;
