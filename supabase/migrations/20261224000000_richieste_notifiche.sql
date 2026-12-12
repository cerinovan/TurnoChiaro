-- Richieste di ferie e permessi dalle dipendenti, e notifiche in app.
--  * leave_requests: la dipendente chiede (richiesta), pianificatore o amministratore decidono (approvata / rifiutata).
--    Una richiesta approvata diventa subito un'assenza nella scheda della persona (employees.absences).
--  * notifications: avvisi per utente (orari pubblicati o cambiati, richieste nuove o decise). Si leggono solo i propri.
-- Si scrive sempre tramite funzioni del database: le tabelle non si modificano direttamente.

-- ---------- Notifiche ----------
create table notifications (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies on delete cascade,
  user_id uuid not null,
  kind text not null check (kind in ('orari-pubblicati', 'orari-aggiornati', 'richiesta-nuova', 'richiesta-decisa')),
  title text not null,
  body text not null default '',
  ref jsonb not null default '{}',
  batch text,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index on notifications (user_id, created_at desc);
create unique index notifications_batch on notifications (user_id, batch) where batch is not null;
alter table notifications enable row level security;
create policy sel on notifications for select using (user_id = auth.uid());
create policy upd on notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on notifications from authenticated, anon;
grant select on notifications to authenticated;
grant update (read_at) on notifications to authenticated;
grant all on notifications to service_role;

-- Dell'avviso si può solo segnare «letto» (mai tornare indietro, né cambiare altro).
create function guard_notification() returns trigger language plpgsql as $$
begin
  if is_service() then return new; end if;
  if (to_jsonb(new) - 'read_at') is distinct from (to_jsonb(old) - 'read_at') or old.read_at is not null then
    raise exception 'Un avviso si può solo segnare come letto' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard_notification before update on notifications for each row execute function guard_notification();

-- Interna: un avviso per ciascun utente indicato. Si tengono 90 giorni di avvisi.
create function notify_users(p_company uuid, p_users uuid[], p_kind text, p_title text, p_body text, p_ref jsonb default '{}')
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_users is null or cardinality(p_users) = 0 then return; end if;
  insert into notifications (company_id, user_id, kind, title, body, ref)
    select p_company, u, p_kind, p_title, p_body, coalesce(p_ref, '{}') from unnest(p_users) u;
  delete from notifications where company_id = p_company and created_at < now() - interval '90 days';
end $$;
revoke execute on function notify_users from public, anon, authenticated;

-- Testo di un avviso di pubblicazione, dai conteggi in ref: { updated, total, added, removed, provisional }.
create function publication_text(p_ref jsonb) returns text[] language sql immutable as $$
  select case when coalesce((p_ref->>'updated')::boolean, false)
    then array['Il tuo orario è cambiato', format('%s turni nuovi o spostati, %s tolti rispetto alla versione precedente. Ora hai %s turni nel periodo.%s',
      p_ref->>'added', p_ref->>'removed', p_ref->>'total', case when coalesce((p_ref->>'provisional')::boolean, false) then ' Gli orari sono ancora provvisori.' else '' end)]
    else array['Orari pubblicati', format('Hai %s turni nel periodo pubblicato.%s', p_ref->>'total',
      case when coalesce((p_ref->>'provisional')::boolean, false) then ' Gli orari sono ancora provvisori.' else '' end)] end;
$$;
create function merge_pub_ref(a jsonb, b jsonb) returns jsonb language sql immutable as $$
  select jsonb_build_object(
    'updated', coalesce((a->>'updated')::boolean, false) or coalesce((b->>'updated')::boolean, false),
    'provisional', coalesce((a->>'provisional')::boolean, false) or coalesce((b->>'provisional')::boolean, false),
    'total', coalesce((a->>'total')::int, 0) + coalesce((b->>'total')::int, 0),
    'added', coalesce((a->>'added')::int, 0) + coalesce((b->>'added')::int, 0),
    'removed', coalesce((a->>'removed')::int, 0) + coalesce((b->>'removed')::int, 0),
    'week', least(a->>'week', b->>'week'));
$$;

-- ---------- Pubblicazione: ora avvisa le persone interessate ----------
drop function finalize_publish(uuid, uuid, text, jsonb, jsonb, uuid[], date, date, boolean, jsonb, text);
create function finalize_publish(p_schedule uuid, p_user uuid, p_user_name text, p_snapshot jsonb, p_summary jsonb,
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
      select user_id, jsonb_build_object('updated', upd, 'provisional', coalesce(p_provisional, false), 'total', total, 'added', added, 'removed', removed, 'week', s.week_start::text) as ref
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
revoke execute on function finalize_publish from public, anon, authenticated;
grant execute on function finalize_publish to service_role;

-- ---------- Richieste di ferie e permessi ----------
create table leave_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies on delete cascade,
  employee_id uuid not null,
  from_date date not null,
  to_date date not null,
  kind text not null check (kind in ('ferie', 'permesso', 'recupero', 'altro')),
  note text not null default '' check (char_length(note) <= 300),
  status text not null default 'richiesta' check (status in ('richiesta', 'approvata', 'rifiutata', 'annullata')),
  requested_by uuid not null,
  decided_by uuid,
  decided_by_name text,
  decided_at timestamptz,
  decision_note text not null default '' check (char_length(decision_note) <= 300),
  created_at timestamptz not null default now(),
  foreign key (company_id, employee_id) references employees (company_id, id) on delete cascade,
  check (to_date >= from_date and to_date - from_date <= 120)
);
create index on leave_requests (company_id, status, from_date);
create index on leave_requests (employee_id);
alter table leave_requests enable row level security;
-- Le vedono pianificatore e amministratore (tutte) e la persona che le ha fatte (le sue). Si scrive solo con le funzioni sotto.
-- (my_employee è security definer: un dipendente non può leggere la tabella memberships.)
create function my_employee(p_company uuid) returns uuid language sql stable security definer set search_path = public as $$
  select m.employee_id from memberships m where m.company_id = p_company and m.user_id = auth.uid() and m.active;
$$;
grant execute on function my_employee to authenticated;
create policy sel on leave_requests for select using (has_role(company_id) or employee_id = my_employee(company_id));
revoke all on leave_requests from authenticated, anon;
grant select on leave_requests to authenticated;
grant all on leave_requests to service_role;

create function request_leave(p_company uuid, p_from date, p_to date, p_kind text, p_note text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare emp uuid; ename text; rid uuid; kl text;
begin
  select m.employee_id into emp from memberships m where m.company_id = p_company and m.user_id = auth.uid() and m.active;
  if emp is null then raise exception 'Il tuo account non è collegato a una persona' using errcode = '42501'; end if;
  if not exists (select 1 from companies where id = p_company and status = 'attiva') then raise exception 'Azienda non attiva: sola lettura' using errcode = '42501'; end if;
  select first_name || case when last_name = '' then '' else ' ' || last_name end into ename from employees where id = emp and company_id = p_company and active;
  if ename is null then raise exception 'La tua scheda non è attiva' using errcode = '42501'; end if;
  if p_kind is null or p_kind not in ('ferie', 'permesso', 'recupero', 'altro') then raise exception 'Tipo di richiesta non valido' using errcode = '22023'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Date non valide' using errcode = '22023'; end if;
  if p_to - p_from > 120 then raise exception 'Periodo troppo lungo (massimo 120 giorni)' using errcode = '22023'; end if;
  if p_from < current_date - 31 then raise exception 'La data di inizio è troppo indietro' using errcode = '22023'; end if;
  if exists (select 1 from leave_requests r where r.company_id = p_company and r.employee_id = emp and r.status in ('richiesta', 'approvata')
      and daterange(r.from_date, r.to_date, '[]') && daterange(p_from, p_to, '[]')) then
    raise exception 'Hai già una richiesta in quei giorni' using errcode = '23505';
  end if;
  if (select count(*) from leave_requests r where r.employee_id = emp and r.status = 'richiesta') >= 10 then
    raise exception 'Hai troppe richieste in attesa: aspetta una risposta' using errcode = '22023';
  end if;
  insert into leave_requests (company_id, employee_id, from_date, to_date, kind, note, requested_by)
    values (p_company, emp, p_from, p_to, p_kind, left(coalesce(p_note, ''), 300), auth.uid()) returning id into rid;
  kl := case p_kind when 'ferie' then 'ferie' when 'permesso' then 'permesso' when 'recupero' then 'recupero ore' else 'assenza' end;
  perform notify_users(p_company, array(select user_id from memberships where company_id = p_company and active and role in ('amministratore', 'pianificatore') and user_id <> auth.uid()),
    'richiesta-nuova', 'Nuova richiesta', format('%s chiede %s dal %s al %s.', ename, kl, to_char(p_from, 'DD/MM'), to_char(p_to, 'DD/MM')), jsonb_build_object('requestId', rid));
  return rid;
end $$;

create function cancel_leave(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare r leave_requests;
begin
  select * into r from leave_requests where id = p_id for update;
  if r.id is null or not exists (select 1 from memberships m where m.company_id = r.company_id and m.user_id = auth.uid() and m.active and m.employee_id = r.employee_id) then
    raise exception 'Richiesta non trovata' using errcode = 'P0002';
  end if;
  if r.status <> 'richiesta' then raise exception 'Si può annullare solo una richiesta in attesa' using errcode = '42501'; end if;
  update leave_requests set status = 'annullata' where id = p_id;
end $$;

-- Pianificatore o amministratore decidono. Se approvano, la richiesta diventa un'assenza della persona;
-- il risultato dice anche quanti turni (bozza o pubblicati) ha già in quei giorni, da sistemare a mano.
create function decide_leave(p_id uuid, p_approve boolean, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare r leave_requests; who text; ab jsonb; n int := 0; ename text; self boolean;
begin
  select * into r from leave_requests where id = p_id for update;
  if r.id is null or not has_role(r.company_id) then raise exception 'Richiesta non trovata' using errcode = 'P0002'; end if;
  if r.status <> 'richiesta' then raise exception 'La richiesta è già stata decisa' using errcode = '42501'; end if;
  self := exists (select 1 from memberships m where m.company_id = r.company_id and m.user_id = auth.uid() and m.employee_id = r.employee_id);
  if self and not is_admin(r.company_id) then raise exception 'La tua richiesta la decide un amministratore' using errcode = '42501'; end if;
  who := coalesce((select email from auth.users where id = auth.uid()), '');
  update leave_requests set status = case when p_approve then 'approvata' else 'rifiutata' end, decided_by = auth.uid(), decided_by_name = who,
    decided_at = now(), decision_note = left(coalesce(p_note, ''), 300) where id = p_id;
  select first_name || case when last_name = '' then '' else ' ' || last_name end into ename from employees where id = r.employee_id;
  if p_approve then
    ab := jsonb_build_object('id', gen_random_uuid()::text, 'from', r.from_date::text, 'to', r.to_date::text, 'kind', r.kind, 'note', r.note);
    update employees set absences = absences || jsonb_build_array(ab) where id = r.employee_id and company_id = r.company_id;
    select count(*) into n from shifts x join schedules sc on sc.id = x.schedule_id
      where x.company_id = r.company_id and x.employee_id = r.employee_id and x.date between r.from_date and r.to_date and sc.status in ('bozza', 'pubblicato');
  end if;
  perform notify_users(r.company_id, array(select user_id from memberships where company_id = r.company_id and active and employee_id = r.employee_id),
    'richiesta-decisa', case when p_approve then 'Richiesta approvata' else 'Richiesta rifiutata' end,
    format('Dal %s al %s: %s.%s', to_char(r.from_date, 'DD/MM'), to_char(r.to_date, 'DD/MM'), case when p_approve then 'approvata' else 'non accolta' end,
      case when coalesce(trim(p_note), '') <> '' then ' «' || left(trim(p_note), 300) || '»' else '' end), jsonb_build_object('requestId', r.id));
  insert into audit (company_id, user_id, actor, action) values (r.company_id, auth.uid(), who,
    format('Richiesta di %s (%s – %s): %s', ename, to_char(r.from_date, 'DD/MM'), to_char(r.to_date, 'DD/MM'), case when p_approve then 'approvata' else 'rifiutata' end));
  return jsonb_build_object('absence', ab, 'conflicts', n);
end $$;
revoke execute on function request_leave, cancel_leave, decide_leave from public, anon;
grant execute on function request_leave, cancel_leave, decide_leave to authenticated;
