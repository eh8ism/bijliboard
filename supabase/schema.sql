create table if not exists localities (
  id serial primary key,
  name text not null,
  city text not null,
  lat double precision not null,
  lng double precision not null
);

create table if not exists reports (
  id bigint generated always as identity primary key,
  locality_id int not null references localities(id) on delete cascade,
  kind text not null check (kind in ('out','restored')),
  device_id text not null,
  is_sim boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists reports_loc_time on reports (locality_id, created_at desc);

create or replace function block_dupes() returns trigger language plpgsql as $$
begin
  if exists (
    select 1 from reports
    where locality_id = new.locality_id and device_id = new.device_id
      and kind = new.kind and created_at > now() - interval '10 minutes'
  ) then
    raise exception 'duplicate report';
  end if;
  return new;
end $$;
drop trigger if exists t_dupes on reports;
create trigger t_dupes before insert on reports for each row execute function block_dupes();

alter table localities enable row level security;
alter table reports enable row level security;
create policy "read localities" on localities for select using (true);
create policy "read reports" on reports for select using (true);
create policy "insert reports" on reports for insert
  with check (kind in ('out','restored') and created_at > now() - interval '1 minute');

alter publication supabase_realtime add table reports;

insert into localities (name, city, lat, lng) values
 ('Attock City','Attock',33.7667,72.3598),
 ('G-11','Islamabad',33.6707,72.9817),
 ('Satellite Town','Rawalpindi',33.6430,73.0650),
 ('Johar Town','Lahore',31.4697,74.2728),
 ('Model Town','Lahore',31.4833,74.3167),
 ('Gulshan-e-Iqbal','Karachi',24.9215,67.0920),
 ('DHA Phase 6','Karachi',24.8000,67.0600),
 ('Hayatabad','Peshawar',33.9800,71.4300),
 ('Madina Town','Faisalabad',31.4180,73.0790),
 ('Multan Cantt','Multan',30.1960,71.4750),
 ('Satellite Town','Quetta',30.2000,67.0200);

-- labeled sample history (is_sim = true), afternoon outages over the last 6 days
do $$
declare l record; d int; s timestamptz; i int; dur int;
begin
  for l in select id from localities loop
    for d in 1..6 loop
      if random() < 0.75 then
        s := date_trunc('day', now()) - (d || ' days')::interval
             + interval '9 hours' + (random()*120 || ' minutes')::interval;
        dur := 20 + floor(random()*70)::int;
        for i in 1..3 loop
          insert into reports (locality_id, kind, device_id, is_sim, created_at)
          values (l.id, 'out', 'sim-seed-o'||i||'-'||l.id||'-'||d, true, s + (i*2 || ' minutes')::interval);
        end loop;
        for i in 1..2 loop
          insert into reports (locality_id, kind, device_id, is_sim, created_at)
          values (l.id, 'restored', 'sim-seed-r'||i||'-'||l.id||'-'||d, true, s + ((dur+i) || ' minutes')::interval);
        end loop;
      end if;
    end loop;
  end loop;
end $$;
