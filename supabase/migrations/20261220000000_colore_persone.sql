-- Colore di ogni persona nei calendari (scelto dall'amministratore). Vuoto = colore predefinito.
alter table employees add column color text check (color is null or color ~ '^#[0-9a-fA-F]{6}$');

-- Anche i dipendenti vedono i colori scelti.
create or replace function published_roster(p_company uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not is_member(p_company) then raise exception 'Azienda non trovata' using errcode = 'P0002'; end if;
  return jsonb_build_object(
    'company', (select jsonb_build_object('id', id, 'name', name, 'status', status, 'settings', settings) from companies where id = p_company),
    'me', (select employee_id from memberships where company_id = p_company and user_id = auth.uid()),
    'stores', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code, 'name', name, 'active', active, 'opening', opening,
      'exceptions', exceptions, 'overlap_days', overlap_days, 'template_ids', template_ids, 'staff_per_slot', staff_per_slot) order by name)
      from stores where company_id = p_company), '[]'),
    'employees', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'first_name', first_name, 'last_name', last_name, 'active', active,
      'base_store_id', base_store_id, 'color', color) order by first_name, last_name) from employees where company_id = p_company), '[]'),
    'templates', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'store_id', store_id, 'name', name, 'start_min', start_min,
      'end_min', end_min, 'type', type, 'enabled', enabled)) from shift_templates where company_id = p_company), '[]'),
    'schedules', coalesce((
      with pick as (
        select distinct on (p.week_start, st.id, d.day) p.id as schedule_id, p.week_start, st.id as store_id, d.day::date as day, p.version, p.published_at
        from schedules p join stores st on st.company_id = p.company_id
          cross join lateral generate_series(coalesce(p.published_from, p.week_start), coalesce(p.published_to, p.week_start + 6), interval '1 day') d(day)
        where p.company_id = p_company and p.status in ('pubblicato', 'sostituito') and p.published_at is not null
          and (p.published_stores is null or st.id = any(p.published_stores))
        order by p.week_start, st.id, d.day, p.published_at desc
      ), weeks as (select week_start, max(version) as version, max(published_at) as published_at from pick group by week_start)
      select jsonb_agg(jsonb_build_object('week_start', w.week_start, 'version', w.version, 'published_at', w.published_at,
        'days', (select jsonb_agg(distinct k.day) from pick k where k.week_start = w.week_start),
        'provisional', exists (select 1 from pick k join schedules sc on sc.id = k.schedule_id where k.week_start = w.week_start and sc.provisional),
        'open', coalesce((select jsonb_agg(jsonb_build_object('store_id', o->>'store_id', 'date', o->>'date', 'template_id', o->>'template_id',
            'start_min', (o->>'start')::int, 'end_min', (o->>'end')::int, 'overlap', coalesce((o->>'overlap')::boolean, false)))
          from pick k join schedules sc on sc.id = k.schedule_id
            cross join lateral jsonb_array_elements(sc.open_issues) o
          where k.week_start = w.week_start and (o->>'store_id')::uuid = k.store_id and (o->>'date')::date = k.day), '[]'),
        'shifts', coalesce((select jsonb_agg(jsonb_build_object('employee_id', x.employee_id, 'store_id', x.store_id, 'date', x.date,
          'template_id', x.template_id, 'start_min', x.start_min, 'end_min', x.end_min, 'kind', x.kind) order by x.date, x.start_min)
          from pick k join shifts x on x.schedule_id = k.schedule_id and x.store_id = k.store_id and x.date = k.day where k.week_start = w.week_start), '[]'))
        order by w.week_start)
      from weeks w), '[]')
  );
end $$;
