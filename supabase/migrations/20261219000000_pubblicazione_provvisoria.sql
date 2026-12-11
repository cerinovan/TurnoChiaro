-- Pubblicazione provvisoria: si possono pubblicare orari non ancora completi (turni scoperti, ore da sistemare).
-- provisional = true: le colleghe vedono l'avviso «orari provvisori»; open_issues = le caselle ancora da assegnare;
-- forced_reason = motivazione di un amministratore che ha pubblicato nonostante errori veri.
alter table schedules add column provisional boolean not null default false,
  add column open_issues jsonb not null default '[]',
  add column forced_reason text;

drop function finalize_publish(uuid, uuid, text, jsonb, jsonb, uuid[], date, date);
create function finalize_publish(p_schedule uuid, p_user uuid, p_user_name text, p_snapshot jsonb, p_summary jsonb,
  p_stores uuid[] default null, p_from date default null, p_to date default null,
  p_provisional boolean default false, p_open jsonb default '[]', p_forced_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare s schedules; names text; f date; t date;
begin
  select * into s from schedules where id = p_schedule for update;
  if s.id is null then raise exception 'Piano inesistente' using errcode = 'P0002'; end if;
  if s.status <> 'bozza' then raise exception 'Solo una bozza può essere pubblicata' using errcode = '42501'; end if;
  if p_stores is not null and (cardinality(p_stores) = 0 or exists (select 1 from unnest(p_stores) x where not exists
      (select 1 from stores st where st.id = x and st.company_id = s.company_id))) then
    raise exception 'Negozio non valido' using errcode = '22023';
  end if;
  f := greatest(coalesce(p_from, s.week_start), s.week_start);
  t := least(coalesce(p_to, s.week_start + 6), s.week_start + 6);
  if f > t then raise exception 'Periodo fuori dalla settimana' using errcode = '22023'; end if;
  perform set_config('turnochiaro.publishing', 'on', true);
  update schedules set status = 'sostituito' where company_id = s.company_id and week_start = s.week_start and status = 'pubblicato'
    and (p_stores is null or (published_stores is not null and published_stores <@ p_stores))
    and f <= coalesce(published_from, week_start) and t >= coalesce(published_to, week_start + 6);
  update schedules set status = 'pubblicato', published_by = p_user, published_by_name = p_user_name, published_at = now(),
    config_snapshot = p_snapshot, summary = p_summary, published_stores = p_stores,
    published_from = case when f = s.week_start and t = s.week_start + 6 then null else f end,
    published_to = case when f = s.week_start and t = s.week_start + 6 then null else t end,
    provisional = coalesce(p_provisional, false), open_issues = coalesce(p_open, '[]'::jsonb),
    forced_reason = nullif(trim(coalesce(p_forced_reason, '')), '')
  where id = p_schedule;
  perform set_config('turnochiaro.publishing', 'off', true);
  select string_agg(name, ', ' order by name) into names from stores where id = any(p_stores);
  insert into audit (company_id, user_id, actor, action)
    values (s.company_id, p_user, p_user_name, format('Settimana %s: pubblicata v%s%s%s%s%s', s.week_start, s.version,
      case when f = s.week_start and t = s.week_start + 6 then '' else format(' (giorni %s – %s)', to_char(f, 'DD/MM'), to_char(t, 'DD/MM')) end,
      case when p_stores is null then '' else ' (solo ' || names || ')' end,
      case when coalesce(p_provisional, false) then ' — PROVVISORIA' else '' end,
      case when nullif(trim(coalesce(p_forced_reason, '')), '') is not null then ' — forzata: ' || trim(p_forced_reason) else '' end));
end $$;
revoke execute on function finalize_publish from public, anon, authenticated;
grant execute on function finalize_publish to service_role;

-- Turni visibili ai dipendenti, con l'avviso «provvisorio» e le caselle ancora da assegnare.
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
      'base_store_id', base_store_id) order by first_name, last_name) from employees where company_id = p_company), '[]'),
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
