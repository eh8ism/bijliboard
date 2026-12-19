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
