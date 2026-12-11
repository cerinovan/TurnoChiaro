-- Accesso legato alle persone.
-- L'amministratore scrive nella scheda di una persona l'email con cui si registrerà e il livello di accesso.
-- Chi si registra con quell'email (confermata) viene collegato da solo a quella persona e a quell'azienda.
-- Un account che non corrisponde a nessuna persona non vede nulla; un'azienda nuova la crea solo chi è già
-- amministratore, oppure chiunque se la registrazione di nuove aziende è aperta (platform_settings.open_signup).

alter table employees add column email text;
alter table employees add column access_role member_role;
alter table employees add constraint employees_email_valida check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$');
create unique index employees_email_per_azienda on employees (company_id, lower(email)) where email is not null;

-- Impostazioni della piattaforma: una riga sola, leggibile solo dalle funzioni del server.
create table platform_settings (
  id boolean primary key default true check (id),
  open_signup boolean not null default false
);
insert into platform_settings default values;
alter table platform_settings enable row level security;

-- Le persone già collegate a un account ricevono la sua email e il suo ruolo.
update employees e set email = lower(u.email), access_role = m.role
from memberships m join auth.users u on u.id = m.user_id
where m.employee_id = e.id and m.company_id = e.company_id and e.email is null;

-- L'email di un account, solo se confermata.
create function confirmed_email(p_user uuid) returns text language sql stable security definer set search_path = public as $$
  select lower(u.email) from auth.users u where u.id = p_user and u.email_confirmed_at is not null;
$$;

-- Allinea l'accesso di una persona: collega l'account con la sua email, toglie quelli che non corrispondono più.
create function sync_employee_access(p_employee uuid) returns void language plpgsql security definer set search_path = public as $$
declare e employees; uid uuid; cur memberships;
begin
  select * into e from employees where id = p_employee;
  if not found then return; end if;
  if e.email is not null and e.access_role is not null and e.active then
    select u.id into uid from auth.users u where lower(u.email) = lower(e.email) and u.email_confirmed_at is not null;
  end if;
  -- Account collegati a questa persona che non le corrispondono più.
  for cur in select * from memberships where company_id = e.company_id and employee_id = e.id and user_id is distinct from uid loop
    if cur.user_id = auth.uid() then
      raise exception 'Non puoi togliere l''accesso a te stesso: chiedi a un altro amministratore' using errcode = '42501';
    end if;
    delete from memberships where company_id = cur.company_id and user_id = cur.user_id;
    insert into audit (company_id, user_id, action) values (e.company_id, auth.uid(),
      format('Accesso tolto a %s %s', e.first_name, e.last_name));
  end loop;
  if uid is null then return; end if;
  select * into cur from memberships where company_id = e.company_id and user_id = uid;
  if found and cur.role = e.access_role and cur.employee_id is not distinct from e.id and cur.active then return; end if;
  if found and uid = auth.uid() and cur.role = 'amministratore' and e.access_role <> 'amministratore' then
    raise exception 'Non puoi toglierti il ruolo di amministratore: chiedi a un altro amministratore' using errcode = '42501';
  end if;
  if found and cur.employee_id is not null and cur.employee_id <> e.id then
    raise exception 'Questo account è già collegato a un''altra persona dell''azienda' using errcode = '23505';
  end if;
  insert into memberships (company_id, user_id, role, employee_id) values (e.company_id, uid, e.access_role, e.id)
    on conflict (company_id, user_id) do update set role = excluded.role, employee_id = excluded.employee_id, active = true;
  insert into audit (company_id, user_id, action) values (e.company_id, auth.uid(),
    format('Accesso di %s %s: %s', e.first_name, e.last_name, e.access_role));
end $$;

create function employee_email_norm() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.email is not null then new.email := lower(trim(new.email)); end if;
  if new.email = '' then new.email := null; end if;
  return new;
end $$;
create trigger employee_email_norm before insert or update on employees for each row execute function employee_email_norm();

create function employee_access_sync() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform sync_employee_access(new.id);
  return null;
end $$;
create trigger employee_access_ins after insert on employees for each row
  when (new.email is not null and new.access_role is not null) execute function employee_access_sync();
create trigger employee_access_upd after update on employees for each row
  when (old.email is distinct from new.email or old.access_role is distinct from new.access_role or old.active is distinct from new.active)
  execute function employee_access_sync();

-- Chiamata dall'app dopo l'accesso: collega l'account alle persone che hanno la sua email (confermata).
create function claim_access() returns integer language plpgsql security definer set search_path = public as $$
declare mail text := confirmed_email(auth.uid()); e record; n integer := 0;
begin
  if mail is null then return 0; end if;
  for e in select emp.id from employees emp join companies c on c.id = emp.company_id
    where lower(emp.email) = mail and emp.access_role is not null and emp.active and c.status <> 'archiviata' loop
    perform sync_employee_access(e.id); n := n + 1;
  end loop;
  return n;
end $$;

-- Può l'utente creare un'azienda nuova?
create function can_create_company() returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    (select open_signup from platform_settings)
    or exists (select 1 from memberships where user_id = auth.uid() and role = 'amministratore' and active));
$$;

create or replace function create_company(p_name text, p_settings jsonb, p_templates jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if auth.uid() is null then raise exception 'Accesso richiesto' using errcode = '42501'; end if;
  if not can_create_company() then
    raise exception 'Il tuo indirizzo non è tra le persone di nessuna azienda: chiedi all''amministratore di inserirlo nella tua scheda' using errcode = '42501';
  end if;
  insert into companies (name, code, settings) values (p_name, upper(left(regexp_replace(p_name, '[^A-Za-z]', '', 'g'), 3)), p_settings) returning id into cid;
  insert into memberships (company_id, user_id, role) values (cid, auth.uid(), 'amministratore');
  insert into shift_templates (company_id, name, start_min, end_min, type, enabled)
    select cid, t->>'name', (t->>'start')::int, (t->>'end')::int, t->>'type', true from jsonb_array_elements(p_templates) t;
  insert into audit (company_id, user_id, actor, action) values (cid, auth.uid(), coalesce((select email from auth.users where id = auth.uid()), ''), 'Azienda creata');
  return cid;
end $$;

-- L'aggiunta di account senza persona non esiste più: l'accesso si dà dalla scheda della persona.
drop function add_member(uuid, text, member_role, uuid);

-- Facoltativo: blocca già la registrazione di email che non corrispondono a nessuna persona.
-- Si attiva in Supabase: Authentication → Hooks → «Before User Created» → Postgres → public.hook_before_user_created.
create function hook_before_user_created(event jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare mail text := lower(trim(event #>> '{user,email}'));
begin
  if (select open_signup from platform_settings) then return '{}'::jsonb; end if;
  if exists (select 1 from employees e join companies c on c.id = e.company_id
             where lower(e.email) = mail and e.access_role is not null and e.active and c.status <> 'archiviata') then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object('http_code', 403,
    'message', 'Questo indirizzo non è tra le persone di nessuna azienda. Chiedi all''amministratore di inserirlo nella tua scheda.'));
end $$;

revoke execute on function confirmed_email, sync_employee_access, hook_before_user_created from public, anon, authenticated;
grant execute on function claim_access, can_create_company to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    grant execute on function hook_before_user_created to supabase_auth_admin;
  end if;
end $$;
