-- Registro delle ore: saldo da recuperare (extra e recuperi), correzione delle ore fatte, chiusura del mese. Si scrive solo con le funzioni sotto.
--  * hour_ledger: ogni movimento del saldo, in minuti (+ extra, − recupero). Manuali: saldo iniziale e rettifica (con nota). Automatici: quelli della chiusura del mese.
--  * month_adjustments: correzione delle ore fatte da una persona in un mese (con nota), prima della chiusura.
--  * month_closures: mese chiuso, con la fotografia delle ore al momento della chiusura.
-- Le richieste e le assenze possono valere solo poche ore (permesso o recupero di mezza giornata): colonna minutes.

create table hour_ledger (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies on delete cascade,
  employee_id uuid not null,
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  kind text not null check (kind in ('saldo-iniziale', 'rettifica', 'extra', 'recupero')),
  source text not null check (source in ('manuale', 'chiusura')),
  minutes int not null check (minutes <> 0 and abs(minutes) <= 600000),
  note text not null default '' check (char_length(note) <= 300),
  created_by uuid, created_by_name text not null default '', created_at timestamptz not null default now(),
  foreign key (company_id, employee_id) references employees (company_id, id) on delete cascade,
  check ((source = 'chiusura' and kind in ('extra', 'recupero')) or (source = 'manuale' and kind in ('saldo-iniziale', 'rettifica')))
);
create index on hour_ledger (company_id, employee_id, month);
create table month_adjustments (
  company_id uuid not null references companies on delete cascade,
  employee_id uuid not null,
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  minutes int not null check (minutes <> 0 and abs(minutes) <= 60000),
  note text not null default '' check (char_length(note) <= 300),
  updated_by uuid, updated_at timestamptz not null default now(),
  primary key (company_id, employee_id, month),
  foreign key (company_id, employee_id) references employees (company_id, id) on delete cascade
);
create table month_closures (
  company_id uuid not null references companies on delete cascade,
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  closed_by uuid, closed_by_name text not null default '', closed_at timestamptz not null default now(),
  snapshot jsonb not null default '[]',
  primary key (company_id, month)
);
alter table hour_ledger enable row level security; alter table month_adjustments enable row level security; alter table month_closures enable row level security;
create policy sel on hour_ledger for select using (has_role(company_id));
create policy sel on month_adjustments for select using (has_role(company_id));
create policy sel on month_closures for select using (has_role(company_id));
revoke all on hour_ledger, month_adjustments, month_closures from authenticated, anon;
grant select on hour_ledger, month_adjustments, month_closures to authenticated;
grant all on hour_ledger, month_adjustments, month_closures to service_role;

alter table leave_requests add column minutes int check (minutes is null or minutes between 15 and 1440);

-- Saldo iniziale o rettifica a mano (amministratore e pianificatore): la rettifica vuole sempre una nota.
create function add_ledger_entry(p_company uuid, p_employee uuid, p_month text, p_kind text, p_minutes int, p_note text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare rid uuid; who text; ename text;
begin
  if not has_role(p_company) then raise exception 'Non trovato' using errcode = 'P0002'; end if;
  if p_kind not in ('saldo-iniziale', 'rettifica') then raise exception 'Tipo di movimento non valido' using errcode = '22023'; end if;
  if p_month is null or p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'Mese non valido' using errcode = '22023'; end if;
  if p_minutes is null or p_minutes = 0 or abs(p_minutes) > 600000 then raise exception 'Indica un numero di ore diverso da zero' using errcode = '22023'; end if;
  if p_kind = 'rettifica' and length(trim(coalesce(p_note, ''))) = 0 then raise exception 'Scrivi il motivo della rettifica' using errcode = '22023'; end if;
  select first_name || case when last_name = '' then '' else ' ' || last_name end into ename from employees where id = p_employee and company_id = p_company;
  if ename is null then raise exception 'Persona non trovata' using errcode = 'P0002'; end if;
  who := coalesce((select email from auth.users where id = auth.uid()), '');
  insert into hour_ledger (company_id, employee_id, month, kind, source, minutes, note, created_by, created_by_name)
    values (p_company, p_employee, p_month, p_kind, 'manuale', p_minutes, left(coalesce(p_note, ''), 300), auth.uid(), who) returning id into rid;
  insert into audit (company_id, user_id, actor, action) values (p_company, auth.uid(), who,
    format('Saldo ore di %s: %s %s%s', ename, case p_kind when 'saldo-iniziale' then 'saldo iniziale' else 'rettifica' end,
      case when p_minutes > 0 then '+' else '−' end || to_char(abs(p_minutes) / 60.0, 'FM990.0') || ' ore', case when coalesce(trim(p_note), '') <> '' then ' («' || left(trim(p_note), 120) || '»)' else '' end));
  return rid;
end $$;
-- Un movimento manuale sbagliato lo toglie solo un amministratore.
create function delete_ledger_entry(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare r hour_ledger; who text;
begin
  select * into r from hour_ledger where id = p_id for update;
  if r.id is null or not is_admin(r.company_id) then raise exception 'Movimento non trovato' using errcode = 'P0002'; end if;
  if r.source <> 'manuale' then raise exception 'I movimenti della chiusura si tolgono riaprendo il mese' using errcode = '42501'; end if;
  who := coalesce((select email from auth.users where id = auth.uid()), '');
  delete from hour_ledger where id = p_id;
  insert into audit (company_id, user_id, actor, action) values (r.company_id, auth.uid(), who, format('Saldo ore: tolto un movimento manuale di %s ore', to_char(r.minutes / 60.0, 'FM990.0')));
end $$;
-- Correzione delle ore fatte (per persona e mese). Zero la toglie. A mese chiuso non si cambia.
create function set_month_adjustment(p_company uuid, p_employee uuid, p_month text, p_minutes int, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare who text;
begin
  if not has_role(p_company) then raise exception 'Non trovato' using errcode = 'P0002'; end if;
  if p_month is null or p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'Mese non valido' using errcode = '22023'; end if;
  if exists (select 1 from month_closures where company_id = p_company and month = p_month) then raise exception 'Il mese è chiuso: riaprilo per correggere le ore' using errcode = '42501'; end if;
  if not exists (select 1 from employees where id = p_employee and company_id = p_company) then raise exception 'Persona non trovata' using errcode = 'P0002'; end if;
  who := coalesce((select email from auth.users where id = auth.uid()), '');
  if coalesce(p_minutes, 0) = 0 then delete from month_adjustments where company_id = p_company and employee_id = p_employee and month = p_month; return; end if;
  if abs(p_minutes) > 60000 then raise exception 'Correzione troppo grande' using errcode = '22023'; end if;
  if length(trim(coalesce(p_note, ''))) = 0 then raise exception 'Scrivi il motivo della correzione' using errcode = '22023'; end if;
  insert into month_adjustments (company_id, employee_id, month, minutes, note, updated_by) values (p_company, p_employee, p_month, p_minutes, left(trim(p_note), 300), auth.uid())
  on conflict (company_id, employee_id, month) do update set minutes = excluded.minutes, note = excluded.note, updated_by = excluded.updated_by, updated_at = now();
  insert into audit (company_id, user_id, actor, action) values (p_company, auth.uid(), who, format('Ore di %s, %s: correzione %s%s ore («%s»)',
    (select first_name || case when last_name = '' then '' else ' ' || last_name end from employees where id = p_employee), p_month,
    case when p_minutes > 0 then '+' else '−' end, to_char(abs(p_minutes) / 60.0, 'FM990.0'), left(trim(p_note), 120)));
end $$;
-- Chiude il mese: per ogni persona registra nel saldo gli extra (+) e i recuperi (−). Le cifre le calcola l'app con lo stesso motore; qui si controllano e si registrano.
create function close_month(p_company uuid, p_month text, p_rows jsonb) returns void language plpgsql security definer set search_path = public as $$
declare r jsonb; who text; n int := 0;
begin
  if not has_role(p_company) then raise exception 'Non trovato' using errcode = 'P0002'; end if;
  if not exists (select 1 from companies where id = p_company and status = 'attiva') then raise exception 'Azienda non attiva: sola lettura' using errcode = '42501'; end if;
  if p_month is null or p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'Mese non valido' using errcode = '22023'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'Dati della chiusura non validi' using errcode = '22023'; end if;
  if exists (select 1 from month_closures where company_id = p_company and month = p_month) then raise exception 'Il mese è già chiuso' using errcode = '42501'; end if;
  who := coalesce((select email from auth.users where id = auth.uid()), '');
  for r in select * from jsonb_array_elements(p_rows) loop
    if not exists (select 1 from employees where id = (r->>'employee_id')::uuid and company_id = p_company) then raise exception 'Persona non trovata' using errcode = 'P0002'; end if;
    if coalesce((r->>'extra')::int, 0) < 0 or coalesce((r->>'recupero')::int, 0) < 0 then raise exception 'Valori non validi' using errcode = '22023'; end if;
    if coalesce((r->>'extra')::int, 0) > 0 then
      insert into hour_ledger (company_id, employee_id, month, kind, source, minutes, note, created_by, created_by_name)
        values (p_company, (r->>'employee_id')::uuid, p_month, 'extra', 'chiusura', (r->>'extra')::int, '', auth.uid(), who); n := n + 1;
    end if;
    if coalesce((r->>'recupero')::int, 0) > 0 then
      insert into hour_ledger (company_id, employee_id, month, kind, source, minutes, note, created_by, created_by_name)
        values (p_company, (r->>'employee_id')::uuid, p_month, 'recupero', 'chiusura', -(r->>'recupero')::int, '', auth.uid(), who); n := n + 1;
    end if;
  end loop;
  insert into month_closures (company_id, month, closed_by, closed_by_name, snapshot) values (p_company, p_month, auth.uid(), who, p_rows);
  insert into audit (company_id, user_id, actor, action) values (p_company, auth.uid(), who, format('Mese %s chiuso (%s movimenti nel saldo ore)', p_month, n));
end $$;
create function reopen_month(p_company uuid, p_month text) returns void language plpgsql security definer set search_path = public as $$
declare who text;
begin
  if not is_admin(p_company) then raise exception 'Solo un amministratore può riaprire un mese' using errcode = '42501'; end if;
  if not exists (select 1 from month_closures where company_id = p_company and month = p_month) then raise exception 'Il mese non è chiuso' using errcode = '22023'; end if;
  who := coalesce((select email from auth.users where id = auth.uid()), '');
  delete from hour_ledger where company_id = p_company and month = p_month and source = 'chiusura';
  delete from month_closures where company_id = p_company and month = p_month;
  insert into audit (company_id, user_id, actor, action) values (p_company, auth.uid(), who, format('Mese %s riaperto', p_month));
end $$;
revoke execute on function add_ledger_entry, delete_ledger_entry, set_month_adjustment, close_month, reopen_month from public, anon;
grant execute on function add_ledger_entry, delete_ledger_entry, set_month_adjustment, close_month, reopen_month to authenticated;

-- Richieste e assenze a ore
drop function request_leave(uuid, date, date, text, text);
create function request_leave(p_company uuid, p_from date, p_to date, p_kind text, p_note text default '', p_minutes int default null) returns uuid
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
  if p_minutes is not null and (p_minutes not between 15 and 1440 or p_to <> p_from) then raise exception 'Le ore valgono per un solo giorno, da 15 minuti a 24 ore' using errcode = '22023'; end if;
  if p_to - p_from > 120 then raise exception 'Periodo troppo lungo (massimo 120 giorni)' using errcode = '22023'; end if;
  if p_from < current_date - 31 then raise exception 'La data di inizio è troppo indietro' using errcode = '22023'; end if;
  if exists (select 1 from leave_requests r where r.company_id = p_company and r.employee_id = emp and r.status in ('richiesta', 'approvata')
      and daterange(r.from_date, r.to_date, '[]') && daterange(p_from, p_to, '[]')) then
    raise exception 'Hai già una richiesta in quei giorni' using errcode = '23505';
  end if;
  if (select count(*) from leave_requests r where r.employee_id = emp and r.status = 'richiesta') >= 10 then
    raise exception 'Hai troppe richieste in attesa: aspetta una risposta' using errcode = '22023';
  end if;
  insert into leave_requests (company_id, employee_id, from_date, to_date, kind, note, requested_by, minutes)
    values (p_company, emp, p_from, p_to, p_kind, left(coalesce(p_note, ''), 300), auth.uid(), p_minutes) returning id into rid;
  kl := case p_kind when 'ferie' then 'ferie' when 'permesso' then 'permesso' when 'recupero' then 'recupero ore' else 'assenza' end;
  perform notify_users(p_company, array(select user_id from memberships where company_id = p_company and active and role in ('amministratore', 'pianificatore') and user_id <> auth.uid()),
    'richiesta-nuova', 'Nuova richiesta', format('%s chiede %s dal %s al %s.', ename, kl, to_char(p_from, 'DD/MM'), to_char(p_to, 'DD/MM')), jsonb_build_object('requestId', rid));
  return rid;
end $$;


revoke execute on function request_leave from public, anon;
grant execute on function request_leave to authenticated;
create or replace function decide_leave(p_id uuid, p_approve boolean, p_note text default '') returns jsonb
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
    ab := jsonb_build_object('id', gen_random_uuid()::text, 'from', r.from_date::text, 'to', r.to_date::text, 'kind', r.kind, 'note', r.note, 'requestId', r.id::text);
    if r.minutes is not null then ab := ab || jsonb_build_object('minutes', r.minutes); end if;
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

