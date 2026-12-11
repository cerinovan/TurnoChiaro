-- Doppio turno nello stesso giorno forzato da un amministratore.
-- shifts.forced = true vale solo se lo ha messo un amministratore: per gli altri ruoli il trigger lo azzera,
-- salvo che lo stesso turno (persona, negozio, giorno, orario) fosse già forzato in un piano della stessa settimana
-- (così un pianificatore che salva la bozza non cancella la scelta dell'amministratore).
alter table shifts add column forced boolean not null default false;

create function shift_forced_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not new.forced or is_service() or is_admin(new.company_id) then return new; end if;
  if tg_op = 'UPDATE' and old.forced and old.employee_id = new.employee_id and old.store_id = new.store_id
     and old.date = new.date and old.start_min = new.start_min and old.end_min = new.end_min then return new; end if;
  if exists (
    select 1 from shifts x join schedules s on s.id = x.schedule_id and s.company_id = x.company_id
    where x.company_id = new.company_id and x.forced and x.id <> new.id
      and x.employee_id = new.employee_id and x.store_id = new.store_id and x.date = new.date
      and x.start_min = new.start_min and x.end_min = new.end_min
      and s.week_start = (select week_start from schedules where id = new.schedule_id)
  ) then return new; end if;
  new.forced := false;
  return new;
end $$;
revoke execute on function shift_forced_guard from public, anon, authenticated;
create trigger shift_forced_guard before insert or update on shifts for each row execute function shift_forced_guard();

-- save_draft: salva anche «forced».
create or replace function save_draft(p_company uuid, p_schedule uuid, p_week date, p_version int, p_algorithm text, p_shifts jsonb)
returns void language plpgsql set search_path = public as $$
declare old_ids uuid[];
begin
  insert into schedules (id, company_id, week_start, version, status, algorithm, generated_at)
    values (p_schedule, p_company, p_week, p_version, 'bozza', p_algorithm, case when p_algorithm is null then null else now() end)
    on conflict (id) do update set algorithm = excluded.algorithm, generated_at = coalesce(excluded.generated_at, schedules.generated_at);
  -- Le righe vecchie passano su id temporanei e si cancellano dopo: intanto il trigger vi ritrova i turni già forzati.
  with m as (update shifts set id = gen_random_uuid() where schedule_id = p_schedule returning id)
    select coalesce(array_agg(id), '{}') into old_ids from m;
  insert into shifts (id, company_id, schedule_id, employee_id, store_id, date, template_id, start_min, end_min, kind, locked, forced)
    select (s->>'id')::uuid, p_company, p_schedule, (s->>'empId')::uuid, (s->>'storeId')::uuid, (s->>'date')::date,
           (s->>'templateId')::uuid, (s->>'start')::int, (s->>'end')::int, s->>'kind', coalesce((s->>'locked')::boolean, false),
           coalesce((s->>'forced')::boolean, false)
    from jsonb_array_elements(p_shifts) s;
  delete from shifts where id = any (old_ids);
end $$;
grant execute on function save_draft to authenticated;
