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
