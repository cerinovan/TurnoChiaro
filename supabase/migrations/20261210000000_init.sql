-- Turnochiaro — schema iniziale (Fase 1).
-- Isolamento multi-azienda: company_id su ogni tabella + Row-Level Security basata sulle membership.
-- Le chiavi esterne composte (company_id, id) impediscono riferimenti tra aziende diverse.
-- Gli orari sono minuti dalla mezzanotte; le strutture annidate (orari per giorno, profili) sono jsonb
-- nella stessa forma usata dal motore (app/engine.js).

create extension if not exists pgcrypto;

create type member_role as enum ('amministratore', 'pianificatore');

-- ---------- Tabelle ----------
create table companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  legal_name text not null default '',
  code text not null default '',
  timezone text not null default 'Europe/Rome',
  locale text not null default 'it-IT',
  status text not null default 'attiva' check (status in ('attiva', 'sospesa', 'archiviata')),
  settings jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table memberships (
  company_id uuid not null references companies on delete cascade,
  user_id uuid not null,
  role member_role not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (company_id, user_id)
);
create index on memberships (user_id);

create table stores (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies on delete cascade,
  code text not null,
  name text not null check (length(trim(name)) > 0),
  address text not null default '',
  active boolean not null default true,
  opening jsonb not null default '{}',
  exceptions jsonb not null default '{}',
  overlap_days jsonb not null default '{}',
  template_ids jsonb,
  staff_per_slot int check (staff_per_slot > 0),
  updated_at timestamptz not null default now(),
  unique (company_id, code),
  unique (company_id, id)
);

create table employees (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies on delete cascade,
  code text not null,
  first_name text not null,
  last_name text not null default '',
  base_store_id uuid,
  role text not null default '',
  active boolean not null default true,
  profile jsonb not null default '{}',
  availability jsonb not null default '{}',
  weeks jsonb not null default '{}',
  limits jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  unique (company_id, code),
  unique (company_id, id),
  foreign key (company_id, base_store_id) references stores (company_id, id)
);

create table shift_templates (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies on delete cascade,
  store_id uuid,
  name text not null,
  start_min int not null check (start_min between 0 and 1440),
  end_min int not null check (end_min between 0 and 1440),
  type text not null check (type in ('standard', 'overlap', 'custom')),
  enabled boolean not null default true,
  enabled_by text,
  enabled_at timestamptz,
  unique (company_id, id),
  foreign key (company_id, store_id) references stores (company_id, id)
);

create table schedules (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies on delete cascade,
  week_start date not null,
  version int not null check (version > 0),
  status text not null default 'bozza' check (status in ('bozza', 'pubblicato', 'sostituito')),
  algorithm text,
  generated_at timestamptz,
  published_by uuid,
  published_by_name text,
  published_at timestamptz,
  config_snapshot jsonb,
  summary jsonb,
  created_at timestamptz not null default now(),
  unique (company_id, week_start, version),
  unique (company_id, id)
);
create unique index one_draft_per_week on schedules (company_id, week_start) where status = 'bozza';

create table shifts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  schedule_id uuid not null,
  employee_id uuid not null,
  store_id uuid not null,
  date date not null,
  template_id uuid not null,
  start_min int not null check (start_min between 0 and 1440),
  end_min int not null check (end_min between 0 and 1440 and end_min > start_min),
  kind text not null check (kind in ('required', 'overlap', 'extra', 'custom')),
  locked boolean not null default false,
  notes text not null default '',
  foreign key (company_id, schedule_id) references schedules (company_id, id) on delete cascade,
  foreign key (company_id, employee_id) references employees (company_id, id),
  foreign key (company_id, store_id) references stores (company_id, id),
  foreign key (company_id, template_id) references shift_templates (company_id, id)
);
create index on shifts (schedule_id);

create table authorizations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  employee_id uuid not null,
  week_start date not null,
  exception_type text not null,
  target_minutes int not null check (target_minutes > 0),
  template_ids jsonb not null default '[]',
  reason text not null check (length(trim(reason)) > 0),
  approved_by uuid,
  approved_by_name text not null default '',
  approved_at timestamptz not null default now(),
  status text not null default 'approvata' check (status in ('approvata', 'revocata')),
  foreign key (company_id, employee_id) references employees (company_id, id)
);

create table audit (
  id bigint generated always as identity primary key,
  company_id uuid not null references companies on delete cascade,
  at timestamptz not null default now(),
  user_id uuid,
  actor text not null default '',
  action text not null
);
create index on audit (company_id, at desc);

-- ---------- Funzioni di autorizzazione ----------
create function has_role(p_company uuid, p_roles member_role[] default array['amministratore', 'pianificatore']::member_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from memberships m where m.company_id = p_company and m.user_id = auth.uid() and m.active and m.role = any (p_roles));
$$;
create function is_admin(p_company uuid) returns boolean language sql stable as $$
  select has_role(p_company, array['amministratore']::member_role[]);
$$;
create function is_service() returns boolean language sql stable as $$
  select coalesce(auth.role() = 'service_role', false);
$$;

-- ---------- Regole sui dati (valgono anche se l'interfaccia viene aggirata) ----------
-- Il pianificatore può cambiare su un negozio solo i giorni di compresenza.
create function guard_store() returns trigger language plpgsql as $$
begin
  if not is_service() and not is_admin(new.company_id) then
    if (to_jsonb(new) - 'overlap_days' - 'updated_at') is distinct from (to_jsonb(old) - 'overlap_days' - 'updated_at') then
      raise exception 'Solo un amministratore può modificare il negozio, salvo i giorni di compresenza' using errcode = '42501';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger guard_store before update on stores for each row execute function guard_store();

-- Il pianificatore può cambiare di una persona solo target settimanali e disponibilità.
create function guard_employee() returns trigger language plpgsql as $$
begin
  if not is_service() and not is_admin(new.company_id) then
    if (to_jsonb(new) - 'weeks' - 'availability' - 'updated_at') is distinct from (to_jsonb(old) - 'weeks' - 'availability' - 'updated_at') then
      raise exception 'Solo un amministratore può modificare profilo, limiti e anagrafica' using errcode = '42501';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger guard_employee before update on employees for each row execute function guard_employee();

-- Una fascia usata in piani pubblicati non si elimina: si disattiva.
create function guard_template_delete() returns trigger language plpgsql as $$
begin
  if exists (select 1 from shifts s join schedules p on p.id = s.schedule_id
             where s.template_id = old.id and p.status in ('pubblicato', 'sostituito')) then
    raise exception 'La fascia «%» è usata in piani pubblicati: disattivala invece di eliminarla', old.name using errcode = '23503';
  end if;
  return old;
end $$;
create trigger guard_template_delete before delete on shift_templates for each row execute function guard_template_delete();

-- Pubblicazione solo tramite finalize_publish (servizio di pubblicazione); versioni pubblicate immutabili.
create function guard_schedule() returns trigger language plpgsql as $$
declare publishing boolean := coalesce(current_setting('turnochiaro.publishing', true), '') = 'on' and is_service();
begin
  if tg_op = 'INSERT' then
    if new.status <> 'bozza' then raise exception 'Un piano nasce sempre come bozza' using errcode = '42501'; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.status <> 'bozza' then raise exception 'Le versioni pubblicate non si eliminano' using errcode = '42501'; end if;
    return old;
  end if;
  if old.status = 'sostituito' then raise exception 'Versione archiviata: immutabile' using errcode = '42501'; end if;
  if old.status = 'pubblicato' then
    if publishing and new.status = 'sostituito' and (to_jsonb(new) - 'status') = (to_jsonb(old) - 'status') then return new; end if;
    raise exception 'Versione pubblicata: immutabile' using errcode = '42501';
  end if;
  if new.status <> old.status and not publishing then
    raise exception 'La pubblicazione passa dal controllo del server' using errcode = '42501';
  end if;
  if new.company_id <> old.company_id or new.week_start <> old.week_start or new.version <> old.version then
    raise exception 'Azienda, settimana e versione non si cambiano' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard_schedule before insert or update or delete on schedules for each row execute function guard_schedule();

create function guard_shift() returns trigger language plpgsql as $$
declare st text;
begin
  select status into st from schedules where id = case when tg_op = 'DELETE' then old.schedule_id else new.schedule_id end;
  if st is not null and st <> 'bozza' then raise exception 'I turni si modificano solo in bozza' using errcode = '42501'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger guard_shift before insert or update or delete on shifts for each row execute function guard_shift();

create function stamp_authorization() returns trigger language plpgsql as $$
begin
  new.approved_by := auth.uid();
  new.approved_at := now();
  return new;
end $$;
create trigger stamp_authorization before insert on authorizations for each row execute function stamp_authorization();

create function stamp_audit() returns trigger language plpgsql as $$
begin
  if not is_service() then new.user_id := auth.uid(); new.at := now(); end if;
  return new;
end $$;
create trigger stamp_audit before insert on audit for each row execute function stamp_audit();

-- ---------- Row-Level Security ----------
alter table companies enable row level security;
alter table memberships enable row level security;
alter table stores enable row level security;
alter table employees enable row level security;
alter table shift_templates enable row level security;
alter table schedules enable row level security;
alter table shifts enable row level security;
alter table authorizations enable row level security;
alter table audit enable row level security;

create policy sel on companies for select using (has_role(id));
create policy upd on companies for update using (is_admin(id)) with check (is_admin(id));

create policy sel on memberships for select using (has_role(company_id));
create policy upd on memberships for update using (is_admin(company_id) and user_id <> auth.uid()) with check (is_admin(company_id));
create policy del on memberships for delete using (is_admin(company_id) and user_id <> auth.uid());

create policy sel on stores for select using (has_role(company_id));
create policy ins on stores for insert with check (is_admin(company_id));
create policy upd on stores for update using (has_role(company_id)) with check (has_role(company_id));

create policy sel on employees for select using (has_role(company_id));
create policy ins on employees for insert with check (is_admin(company_id));
create policy upd on employees for update using (has_role(company_id)) with check (has_role(company_id));

create policy sel on shift_templates for select using (has_role(company_id));
create policy ins on shift_templates for insert with check (is_admin(company_id));
create policy upd on shift_templates for update using (is_admin(company_id)) with check (is_admin(company_id));
create policy del on shift_templates for delete using (is_admin(company_id));

create policy sel on schedules for select using (has_role(company_id));
create policy ins on schedules for insert with check (has_role(company_id));
create policy upd on schedules for update using (has_role(company_id)) with check (has_role(company_id));
create policy del on schedules for delete using (has_role(company_id));

create policy sel on shifts for select using (has_role(company_id));
create policy ins on shifts for insert with check (has_role(company_id));
create policy upd on shifts for update using (has_role(company_id)) with check (has_role(company_id));
create policy del on shifts for delete using (has_role(company_id));

create policy sel on authorizations for select using (has_role(company_id));
create policy ins on authorizations for insert with check (is_admin(company_id));

create policy sel on audit for select using (has_role(company_id));
create policy ins on audit for insert with check (has_role(company_id));

revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke delete on audit, authorizations, companies from authenticated;
revoke update on audit, authorizations from authenticated;

-- ---------- Funzioni applicative ----------
-- Crea un'azienda con i valori predefiniti passati dal client e rende il creatore amministratore.
create function create_company(p_name text, p_settings jsonb, p_templates jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if auth.uid() is null then raise exception 'Accesso richiesto' using errcode = '42501'; end if;
  insert into companies (name, code, settings) values (p_name, upper(left(regexp_replace(p_name, '[^A-Za-z]', '', 'g'), 3)), p_settings) returning id into cid;
  insert into memberships (company_id, user_id, role) values (cid, auth.uid(), 'amministratore');
  insert into shift_templates (company_id, name, start_min, end_min, type, enabled)
    select cid, t->>'name', (t->>'start')::int, (t->>'end')::int, t->>'type', true from jsonb_array_elements(p_templates) t;
  insert into audit (company_id, user_id, actor, action) values (cid, auth.uid(), coalesce((select email from auth.users where id = auth.uid()), ''), 'Azienda creata');
  return cid;
end $$;

-- Membri con email (le email stanno in auth.users, non leggibile dai client).
create function company_members(p_company uuid)
returns table (user_id uuid, email text, role member_role, active boolean) language sql stable security definer set search_path = public as $$
  select m.user_id, u.email::text, m.role, m.active from memberships m join auth.users u on u.id = m.user_id
  where m.company_id = p_company and has_role(p_company) order by u.email;
$$;

-- Aggiunge un utente già registrato all'azienda.
create function add_member(p_company uuid, p_email text, p_role member_role)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  if not is_admin(p_company) then raise exception 'Solo un amministratore può aggiungere utenti' using errcode = '42501'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(p_email));
  if uid is null then raise exception 'Nessun account con questa email: la persona deve prima registrarsi' using errcode = 'P0002'; end if;
  insert into memberships (company_id, user_id, role) values (p_company, uid, p_role)
    on conflict (company_id, user_id) do update set role = excluded.role, active = true;
  insert into audit (company_id, user_id, action) values (p_company, auth.uid(), format('Utente %s aggiunto come %s', p_email, p_role));
end $$;

-- Salva una bozza in modo atomico (RLS e trigger restano attivi: security invoker).
create function save_draft(p_company uuid, p_schedule uuid, p_week date, p_version int, p_algorithm text, p_shifts jsonb)
returns void language plpgsql set search_path = public as $$
begin
  insert into schedules (id, company_id, week_start, version, status, algorithm, generated_at)
    values (p_schedule, p_company, p_week, p_version, 'bozza', p_algorithm, case when p_algorithm is null then null else now() end)
    on conflict (id) do update set algorithm = excluded.algorithm, generated_at = coalesce(excluded.generated_at, schedules.generated_at);
  delete from shifts where schedule_id = p_schedule;
  insert into shifts (id, company_id, schedule_id, employee_id, store_id, date, template_id, start_min, end_min, kind, locked)
    select (s->>'id')::uuid, p_company, p_schedule, (s->>'empId')::uuid, (s->>'storeId')::uuid, (s->>'date')::date,
           (s->>'templateId')::uuid, (s->>'start')::int, (s->>'end')::int, s->>'kind', coalesce((s->>'locked')::boolean, false)
    from jsonb_array_elements(p_shifts) s;
end $$;

-- Chiamata solo dal servizio di pubblicazione, dopo che il motore ha verificato l'assenza di conflitti rigidi.
create function finalize_publish(p_schedule uuid, p_user uuid, p_user_name text, p_snapshot jsonb, p_summary jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare s schedules;
begin
  select * into s from schedules where id = p_schedule for update;
  if s.id is null then raise exception 'Piano inesistente' using errcode = 'P0002'; end if;
  if s.status <> 'bozza' then raise exception 'Solo una bozza può essere pubblicata' using errcode = '42501'; end if;
  perform set_config('turnochiaro.publishing', 'on', true);
  update schedules set status = 'sostituito' where company_id = s.company_id and week_start = s.week_start and status = 'pubblicato';
  update schedules set status = 'pubblicato', published_by = p_user, published_by_name = p_user_name, published_at = now(),
    config_snapshot = p_snapshot, summary = p_summary where id = p_schedule;
  perform set_config('turnochiaro.publishing', 'off', true);
  insert into audit (company_id, user_id, actor, action)
    values (s.company_id, p_user, p_user_name, format('Settimana %s: pubblicata v%s', s.week_start, s.version));
end $$;

revoke execute on all functions in schema public from public, anon;
grant execute on function has_role, is_admin, is_service, create_company, company_members, add_member, save_draft to authenticated;
revoke execute on function finalize_publish from authenticated;
grant execute on function finalize_publish to service_role;
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
