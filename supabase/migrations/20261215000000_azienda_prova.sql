-- Aziende di prova: si riconoscono da settings.isTest (messo solo alla creazione, poi non si cambia).
-- Solo in un'azienda di prova un amministratore può svuotare tutto il calendario o eliminare l'azienda intera.

create function is_test_company(p_company uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select (settings->>'isTest')::boolean from companies where id = p_company), false);
$$;

-- «isTest» non si aggiunge né si toglie dopo la creazione: un'azienda vera non può diventare di prova.
create function guard_company_test() returns trigger language plpgsql as $$
begin
  if (new.settings->'isTest') is distinct from (old.settings->'isTest') then
    raise exception 'Un''azienda non può diventare di prova (né smettere di esserlo)' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard_company_test before update on companies for each row execute function guard_company_test();

-- Cancellazione dentro le funzioni qui sotto: le protezioni sulle versioni pubblicate si sospendono solo lì
-- (impostazione «turnochiaro.wipe» e utente diverso da quello delle chiamate dirette).
create function wiping() returns boolean language sql stable as $$
  select coalesce(current_setting('turnochiaro.wipe', true), '') = 'on' and current_user not in ('authenticated', 'anon');
$$;

create or replace function guard_schedule() returns trigger language plpgsql as $$
declare publishing boolean := coalesce(current_setting('turnochiaro.publishing', true), '') = 'on' and is_service();
begin
  if tg_op = 'DELETE' and wiping() then return old; end if;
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

create or replace function guard_shift() returns trigger language plpgsql as $$
declare st text;
begin
  if tg_op = 'DELETE' and wiping() then return old; end if;
  select status into st from schedules where id = case when tg_op = 'DELETE' then old.schedule_id else new.schedule_id end;
  if st is not null and st <> 'bozza' then raise exception 'I turni si modificano solo in bozza' using errcode = '42501'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create function check_test_admin(p_company uuid) returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin(p_company) then raise exception 'Solo un amministratore' using errcode = '42501'; end if;
  if not is_test_company(p_company) then raise exception 'Si può fare solo in un''azienda di prova' using errcode = '42501'; end if;
end $$;

-- Svuota tutto il calendario (bozze, versioni pubblicate, ore accettate) di un'azienda di prova.
create function clear_test_calendar(p_company uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  perform check_test_admin(p_company);
  perform set_config('turnochiaro.wipe', 'on', true);
  delete from shifts where company_id = p_company;
  delete from schedules where company_id = p_company;
  delete from authorizations where company_id = p_company;
  perform set_config('turnochiaro.wipe', 'off', true);
  insert into audit (company_id, user_id, actor, action)
    values (p_company, auth.uid(), coalesce((select email from auth.users where id = auth.uid()), ''), 'Calendario dell''azienda di prova svuotato');
end $$;

-- Elimina un'azienda di prova con tutti i suoi dati.
create function delete_test_company(p_company uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  perform check_test_admin(p_company);
  perform set_config('turnochiaro.wipe', 'on', true);
  delete from shifts where company_id = p_company;
  delete from schedules where company_id = p_company;
  delete from authorizations where company_id = p_company;
  delete from audit where company_id = p_company;
  delete from memberships where company_id = p_company;
  delete from employees where company_id = p_company;
  delete from shift_templates where company_id = p_company;
  delete from stores where company_id = p_company;
  delete from companies where id = p_company;
  perform set_config('turnochiaro.wipe', 'off', true);
end $$;

revoke execute on function is_test_company, check_test_admin, wiping, clear_test_calendar, delete_test_company from public, anon;
grant execute on function clear_test_calendar, delete_test_company, is_test_company, wiping to authenticated;
grant execute on function wiping, is_test_company to service_role;
