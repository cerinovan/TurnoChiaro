-- Gli avvisi di pubblicazione dicono il mese («Orari di dicembre pubblicati») e, toccandoli, aprono il calendario del mese.
-- Il mese è quello dei giorni pubblicati (se si pubblica un mese, quello scelto; se si pubblica una settimana intera, quello del suo giovedì).

create or replace function month_list_text(p_months jsonb) returns text language sql immutable as $$
  with m as (
    select (array['gennaio','febbraio','marzo','aprile','maggio','giugno','luglio','agosto','settembre','ottobre','novembre','dicembre'])[substr(x, 6, 2)::int] as n, x
    from jsonb_array_elements_text(coalesce(p_months, '[]'::jsonb)) x where x ~ '^\d{4}-(0[1-9]|1[0-2])$' order by x
  ), c as (select count(*) as k from m)
  select case when (select k from c) = 0 then 'del periodo'
    when (select k from c) = 1 then 'di ' || (select n from m)
    else 'di ' || (select string_agg(n, ', ' order by x) from (select * from m order by x limit (select k from c) - 1) q) || ' e ' || (select n from m order by x desc limit 1) end;
$$;

create or replace function publication_text(p_ref jsonb) returns text[] language sql immutable as $$
  select case when coalesce((p_ref->>'updated')::boolean, false)
    then array[format('Il tuo orario %s è cambiato', month_list_text(p_ref->'months')),
      format('%s turni nuovi o spostati, %s tolti rispetto alla versione precedente. Ora hai %s turni.%s',
        p_ref->>'added', p_ref->>'removed', p_ref->>'total', case when coalesce((p_ref->>'provisional')::boolean, false) then ' Gli orari sono ancora provvisori.' else '' end)]
    else array[format('Orari %s pubblicati', month_list_text(p_ref->'months')),
      format('Hai %s turni.%s', p_ref->>'total', case when coalesce((p_ref->>'provisional')::boolean, false) then ' Gli orari sono ancora provvisori.' else '' end)] end;
$$;

create or replace function merge_pub_ref(a jsonb, b jsonb) returns jsonb language sql immutable as $$
  select jsonb_build_object(
    'updated', coalesce((a->>'updated')::boolean, false) or coalesce((b->>'updated')::boolean, false),
    'provisional', coalesce((a->>'provisional')::boolean, false) or coalesce((b->>'provisional')::boolean, false),
    'total', coalesce((a->>'total')::int, 0) + coalesce((b->>'total')::int, 0),
    'added', coalesce((a->>'added')::int, 0) + coalesce((b->>'added')::int, 0),
    'removed', coalesce((a->>'removed')::int, 0) + coalesce((b->>'removed')::int, 0),
    'week', least(a->>'week', b->>'week'),
    'months', coalesce((select jsonb_agg(distinct m order by m) from jsonb_array_elements_text(coalesce(a->'months', '[]'::jsonb) || coalesce(b->'months', '[]'::jsonb)) m), '[]'::jsonb));
$$;

create or replace function finalize_publish(p_schedule uuid, p_user uuid, p_user_name text, p_snapshot jsonb, p_summary jsonb,
  p_stores uuid[] default null, p_from date default null, p_to date default null,
  p_provisional boolean default false, p_open jsonb default '[]', p_forced_reason text default null,
  p_notify boolean default true, p_batch text default null)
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

  -- Avvisi: a chi ha un account collegato e ha turni nuovi (prima pubblicazione) o turni cambiati (ripubblicazione).
  if coalesce(p_notify, true) then
    with days as (
      select st.id as store_id, d::date as day from stores st
        cross join generate_series(f::timestamp, t::timestamp, interval '1 day') d
      where st.company_id = s.company_id and (p_stores is null or st.id = any(p_stores))
    ), prev as (
      select distinct on (dy.store_id, dy.day) dy.store_id, dy.day, p.id as schedule_id
      from days dy join schedules p on p.company_id = s.company_id and p.week_start = s.week_start and p.id <> p_schedule
        and p.published_at is not null and p.status in ('pubblicato', 'sostituito')
        and (p.published_stores is null or dy.store_id = any(p.published_stores))
        and dy.day between coalesce(p.published_from, p.week_start) and coalesce(p.published_to, p.week_start + 6)
      order by dy.store_id, dy.day, p.published_at desc
    ), old_rows as (
      select x.employee_id, x.store_id, x.date, x.template_id from prev join shifts x on x.schedule_id = prev.schedule_id and x.store_id = prev.store_id and x.date = prev.day
    ), new_rows as (
      select x.employee_id, x.store_id, x.date, x.template_id from shifts x
      where x.schedule_id = p_schedule and x.date between f and t and (p_stores is null or x.store_id = any(p_stores))
    ), had as (select exists (select 1 from prev) as v), members as (
      select user_id, employee_id from memberships where company_id = s.company_id and active and employee_id is not null
    ), agg as (
      select m.user_id,
        (select count(*) from new_rows n where n.employee_id = m.employee_id)::int as total,
        (select count(*) from new_rows n where n.employee_id = m.employee_id and not exists
          (select 1 from old_rows o where o.employee_id = n.employee_id and o.store_id = n.store_id and o.date = n.date and o.template_id = n.template_id))::int as added,
        (select count(*) from old_rows o where o.employee_id = m.employee_id and not exists
          (select 1 from new_rows n where n.employee_id = o.employee_id and n.store_id = o.store_id and n.date = o.date and n.template_id = o.template_id))::int as removed,
        (select v from had) as upd
      from members m
    ), refs as (
      select user_id, jsonb_build_object('updated', upd, 'provisional', coalesce(p_provisional, false), 'total', total, 'added', added, 'removed', removed, 'week', s.week_start::text,
        'months', jsonb_build_array(to_char(case when p_from is null then s.week_start + 3 else f end, 'YYYY-MM'))) as ref
      from agg where case when upd then added + removed > 0 else total > 0 end
    )
    insert into notifications (company_id, user_id, kind, title, body, ref, batch)
      select s.company_id, r.user_id, case when (r.ref->>'updated')::boolean then 'orari-aggiornati' else 'orari-pubblicati' end,
        (publication_text(r.ref))[1], (publication_text(r.ref))[2], r.ref, p_batch
      from refs r
    on conflict (user_id, batch) where batch is not null do update set
      ref = merge_pub_ref(notifications.ref, excluded.ref),
      kind = case when (merge_pub_ref(notifications.ref, excluded.ref)->>'updated')::boolean then 'orari-aggiornati' else 'orari-pubblicati' end,
      title = (publication_text(merge_pub_ref(notifications.ref, excluded.ref)))[1],
      body = (publication_text(merge_pub_ref(notifications.ref, excluded.ref)))[2],
      created_at = now(), read_at = null;
    delete from notifications where company_id = s.company_id and created_at < now() - interval '90 days';
  end if;
end $$;
