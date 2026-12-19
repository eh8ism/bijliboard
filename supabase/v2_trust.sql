alter table reports add column if not exists near boolean not null default true;

create or replace function undo_report(p_id text, p_secret text) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from reports
   where id::text = p_id
     and created_at > now() - interval '2 minutes'
     and device_id = encode(sha256(convert_to(p_secret, 'UTF8')), 'hex');
  get diagnostics n = row_count;
  return n > 0;
end $$;

revoke all on function undo_report(text, text) from public;
grant execute on function undo_report(text, text) to anon, authenticated;

select 'ok' as done;

create or replace function rate_limit_reports() returns trigger language plpgsql as $$
declare c int; l int; same int;
begin
  if new.is_sim then return new; end if;
  select count(*), count(distinct locality_id) into c, l from reports
   where device_id = new.device_id and is_sim = false and created_at > now() - interval '1 hour';
  select count(*) into same from reports
   where device_id = new.device_id and locality_id = new.locality_id and is_sim = false and created_at > now() - interval '1 hour';
  if c >= 10 then raise exception 'rate limit: too many reports from this device, try again later'; end if;
  if same = 0 and l >= 3 then raise exception 'rate limit: one device cannot report from many areas in an hour'; end if;
  return new;
end $$;

drop trigger if exists rate_limit on reports;
create trigger rate_limit before insert on reports for each row execute function rate_limit_reports();

select 'ok' as done;

-- street-level cells (1 km squares)
create table if not exists cells (
  cell text primary key,
  lat double precision not null,
  lng double precision not null,
  name text not null,
  city text not null default '',
  created_at timestamptz not null default now()
);
alter table cells enable row level security;
grant select, insert on cells to anon, authenticated;
drop policy if exists cells_read on cells;
create policy cells_read on cells for select using (true);
drop policy if exists cells_add on cells;
create policy cells_add on cells for insert with check (char_length(name) between 1 and 80 and char_length(city) <= 80);

alter table reports add column if not exists cell text;
alter table reports alter column locality_id drop not null;

update reports r set cell = floor(l.lat*100)::int::text || '_' || floor(l.lng*100)::int::text
  from localities l where r.locality_id = l.id and r.cell is null;

insert into cells (cell, lat, lng, name, city)
select floor(lat*100)::int::text || '_' || floor(lng*100)::int::text, (floor(lat*100)+0.5)/100, (floor(lng*100)+0.5)/100, name, city
from localities
on conflict (cell) do nothing;

create index if not exists reports_cell_idx on reports (cell, created_at);

do $do$ begin
  alter publication supabase_realtime add table cells;
exception when others then null;
end $do$;

do $do$ declare t record; begin
  for t in select tgname from pg_trigger where tgrelid = 'reports'::regclass and not tgisinternal loop
    execute format('drop trigger if exists %I on reports', t.tgname);
  end loop;
end $do$;

create or replace function block_dupes_cell() returns trigger language plpgsql as $$
begin
  if new.cell is null and new.locality_id is not null then
    select floor(lat*100)::int::text || '_' || floor(lng*100)::int::text into new.cell from localities where id = new.locality_id;
  end if;
  if new.cell is null then raise exception 'cell required'; end if;
  if exists (select 1 from reports where device_id = new.device_id and cell = new.cell and kind = new.kind and created_at > now() - interval '10 minutes') then
    raise exception 'duplicate report';
  end if;
  return new;
end $$;

create or replace function rate_limit_reports() returns trigger language plpgsql as $$
declare c int; l int; same int;
begin
  if new.is_sim then return new; end if;
  select count(*), count(distinct cell) into c, l from reports
   where device_id = new.device_id and is_sim = false and created_at > now() - interval '1 hour';
  select count(*) into same from reports
   where device_id = new.device_id and cell = new.cell and is_sim = false and created_at > now() - interval '1 hour';
  if c >= 10 then raise exception 'rate limit: too many reports from this device, try again later'; end if;
  if same = 0 and l >= 3 then raise exception 'rate limit: one device cannot report from many areas in an hour'; end if;
  return new;
end $$;

create trigger block_dupes before insert on reports for each row execute function block_dupes_cell();
create trigger rate_limit before insert on reports for each row execute function rate_limit_reports();

select 'ok' as done;
