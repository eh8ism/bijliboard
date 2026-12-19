create table if not exists providers (
  id bigint generated always as identity primary key,
  org text not null,
  name text not null,
  city text not null,
  email text not null,
  code_hash text not null,
  status text not null default 'pending',
  created_at timestamptz not null default now()
);
create unique index if not exists providers_email on providers (lower(email));
alter table providers enable row level security;
grant select, update on providers to authenticated;
drop policy if exists providers_admin_read on providers;
create policy providers_admin_read on providers for select to authenticated using (is_admin());
drop policy if exists providers_admin_upd on providers;
create policy providers_admin_upd on providers for update to authenticated using (is_admin()) with check (is_admin());

create table if not exists notices (
  id bigint generated always as identity primary key,
  provider_id bigint not null references providers(id) on delete cascade,
  org text not null,
  provider_name text not null,
  city text not null,
  cells text[] not null default '{}',
  area_label text not null default '',
  kind text not null check (kind in ('repair','loadshed','other')),
  message text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  cancelled boolean not null default false,
  mailed boolean not null default false,
  created_at timestamptz not null default now()
);
alter table notices enable row level security;
grant select on notices to anon, authenticated;
grant update on notices to authenticated;
drop policy if exists notices_read on notices;
create policy notices_read on notices for select using (true);
drop policy if exists notices_admin_upd on notices;
create policy notices_admin_upd on notices for update to authenticated using (is_admin()) with check (is_admin());

create table if not exists subscribers (
  id bigint generated always as identity primary key,
  device_id text not null unique,
  email text,
  cell text,
  city text not null default '',
  push jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table subscribers enable row level security;

create or replace function hash_code(p_email text, p_code text) returns text
language sql immutable as $$
  select encode(sha256(convert_to(lower(p_email) || ':' || p_code, 'UTF8')), 'hex')
$$;
revoke all on function hash_code(text, text) from public;

create or replace function register_provider(p_org text, p_name text, p_city text, p_email text, p_code text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if char_length(p_name) not between 2 and 100 or char_length(p_org) not between 2 and 40
     or char_length(p_city) not between 2 and 40 or position('@' in p_email) < 2
     or char_length(p_email) > 200 or char_length(p_code) < 6 or char_length(p_code) > 100 then
    raise exception 'invalid details';
  end if;
  if (select count(*) from providers where status = 'pending') >= 50 then raise exception 'too many pending requests'; end if;
  if exists (select 1 from providers where lower(email) = lower(p_email)) then raise exception 'this email is already registered'; end if;
  insert into providers (org, name, city, email, code_hash) values (p_org, p_name, p_city, lower(p_email), hash_code(p_email, p_code));
  return true;
end $$;

create or replace function provider_login(p_email text, p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r providers;
begin
  perform pg_sleep(0.4);
  select * into r from providers where lower(email) = lower(p_email) and code_hash = hash_code(p_email, p_code);
  if not found then return null; end if;
  return jsonb_build_object('id', r.id, 'org', r.org, 'name', r.name, 'city', r.city, 'status', r.status);
end $$;

create or replace function post_notice(p_email text, p_code text, p_kind text, p_cells text[], p_area text, p_message text, p_start timestamptz, p_end timestamptz) returns bigint
language plpgsql security definer set search_path = public as $$
declare r providers; nid bigint;
begin
  perform pg_sleep(0.2);
  select * into r from providers where lower(email) = lower(p_email) and code_hash = hash_code(p_email, p_code);
  if not found then raise exception 'wrong email or passcode'; end if;
  if r.status <> 'approved' then raise exception 'your organisation is not approved yet'; end if;
  if p_kind not in ('repair','loadshed','other') then raise exception 'bad notice type'; end if;
  if p_end <= p_start or p_end > p_start + interval '7 days' or p_end < now() then raise exception 'check the start and end times'; end if;
  if char_length(p_message) not between 10 and 700 or char_length(p_area) > 200 or coalesce(array_length(p_cells, 1), 0) > 40 then raise exception 'message or area is too long'; end if;
  if (select count(*) from notices where provider_id = r.id and created_at > now() - interval '1 day') >= 30 then raise exception 'daily notice limit reached'; end if;
  insert into notices (provider_id, org, provider_name, city, cells, area_label, kind, message, starts_at, ends_at)
  values (r.id, r.org, r.name, r.city, coalesce(p_cells, '{}'), p_area, p_kind, p_message, p_start, p_end)
  returning id into nid;
  return nid;
end $$;

create or replace function cancel_notice(p_email text, p_code text, p_id bigint) returns boolean
language plpgsql security definer set search_path = public as $$
declare r providers; n int;
begin
  select * into r from providers where lower(email) = lower(p_email) and code_hash = hash_code(p_email, p_code);
  if not found then return false; end if;
  update notices set cancelled = true where id = p_id and provider_id = r.id;
  get diagnostics n = row_count;
  return n > 0;
end $$;

create or replace function save_subscriber(p_device text, p_email text, p_cell text, p_city text, p_push jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if char_length(p_device) <> 64 or char_length(coalesce(p_email, '')) > 200
     or char_length(coalesce(p_cell, '')) > 30 or char_length(coalesce(p_city, '')) > 100 then
    raise exception 'invalid';
  end if;
  if p_email is not null and position('@' in p_email) < 2 then p_email := null; end if;
  insert into subscribers (device_id, email, cell, city, push)
  values (p_device, lower(p_email), p_cell, coalesce(p_city, ''), p_push)
  on conflict (device_id) do update set
    email = coalesce(excluded.email, subscribers.email),
    cell = excluded.cell,
    city = excluded.city,
    push = coalesce(excluded.push, subscribers.push),
    updated_at = now();
  return true;
end $$;

revoke all on function register_provider(text, text, text, text, text) from public;
revoke all on function provider_login(text, text) from public;
revoke all on function post_notice(text, text, text, text[], text, text, timestamptz, timestamptz) from public;
revoke all on function cancel_notice(text, text, bigint) from public;
revoke all on function save_subscriber(text, text, text, text, jsonb) from public;
grant execute on function register_provider(text, text, text, text, text) to anon, authenticated;
grant execute on function provider_login(text, text) to anon, authenticated;
grant execute on function post_notice(text, text, text, text[], text, text, timestamptz, timestamptz) to anon, authenticated;
grant execute on function cancel_notice(text, text, bigint) to anon, authenticated;
grant execute on function save_subscriber(text, text, text, text, jsonb) to anon, authenticated;

do $do$ begin
  alter publication supabase_realtime add table notices;
exception when others then null;
end $do$;

insert into cells (cell, lat, lng, name, city)
select floor(v.lat*100)::int::text || '_' || floor(v.lng*100)::int::text, (floor(v.lat*100)+0.5)/100, (floor(v.lng*100)+0.5)/100, v.nm, v.ct
from (values
  (33.7100, 73.0600, 'Blue Area', 'Islamabad'),
  (33.7290, 73.0790, 'F-6', 'Islamabad'),
  (33.7190, 73.0560, 'F-7', 'Islamabad'),
  (33.6930, 73.0120, 'F-10', 'Islamabad'),
  (33.6950, 73.0350, 'G-9', 'Islamabad'),
  (33.6680, 72.9870, 'G-11', 'Islamabad'),
  (33.6650, 73.0750, 'I-8', 'Islamabad'),
  (33.6990, 72.9780, 'E-11', 'Islamabad'),
  (33.5980, 73.0480, 'Saddar', 'Rawalpindi'),
  (33.6370, 73.0650, 'Satellite Town', 'Rawalpindi'),
  (33.6190, 73.0990, 'Chaklala', 'Rawalpindi'),
  (33.6110, 73.0620, 'Committee Chowk', 'Rawalpindi'),
  (33.6050, 73.0540, 'Raja Bazaar', 'Rawalpindi'),
  (33.6040, 73.0220, 'Westridge', 'Rawalpindi'),
  (33.5540, 73.0700, 'Adiala Road', 'Rawalpindi')
) as v(lat, lng, nm, ct)
on conflict (cell) do nothing;

do $do$ declare c text; begin
  select command into c from cron.job where jobname = 'bb-reminders' limit 1;
  if c is not null then
    perform cron.schedule('bb-notices', '* * * * *', replace(c, '/functions/v1/reminders', '/functions/v1/reminders?notices=1'));
  end if;
end $do$;

select 'ok' as done;