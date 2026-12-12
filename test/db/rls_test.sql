-- Test di isolamento e permessi lato database. Ogni assert che fallisce interrompe lo script.
\set ON_ERROR_STOP on
set client_min_messages = notice;

create function pg_temp.as_user(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, false);
  execute 'set role authenticated';
end $$;
create function pg_temp.as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, false);
  execute 'set role service_role';
end $$;
create function pg_temp.fails(p_sql text, p_label text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then raise notice 'ok (respinto): % — %', p_label, sqlerrm; return; end;
  raise exception 'DOVEVA FALLIRE: %', p_label;
end $$;
create function pg_temp.ok(p_cond boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_cond, false) then raise exception 'ASSERT FALLITO: %', p_label; end if;
  raise notice 'ok: %', p_label;
end $$;
grant execute on all functions in schema pg_temp to authenticated, service_role, anon;

insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a', 'alice@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bob@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carol@example.com');

-- Le prime aziende si creano con la registrazione aperta; poi si chiude.
update platform_settings set open_signup = true;

create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated, service_role, anon;

-- Alice crea l'azienda A, Carol l'azienda B.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into ids select 'A', create_company('Aurora', '{"opening":{},"allowedTargets":[1440,1800,2160],"staffPerSlot":1}',
  '[{"name":"Mattina","start":540,"end":900,"type":"standard"},{"name":"Pomeriggio","start":900,"end":1260,"type":"standard"}]');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into ids select 'B', create_company('Levante', '{"opening":{}}', '[{"name":"Apertura","start":480,"end":840,"type":"standard"}]');
insert into stores (company_id, code, name) select v, 'POR', 'Porto' from ids where k = 'B' returning id \gset storeb_
insert into employees (company_id, code, first_name) select v, 'E1', 'Chiara' from ids where k = 'B' returning id \gset empb_
reset role;
update platform_settings set open_signup = false;

-- Alice popola A.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok((select count(*) from companies) = 1, 'Alice vede solo la propria azienda');
select pg_temp.ok((select count(*) from shift_templates) = 2, 'fasce predefinite create con l''azienda');
insert into stores (company_id, code, name) select v, 'CEN', 'Centro' from ids where k = 'A' returning id \gset store_
insert into employees (company_id, code, first_name, base_store_id) select v, 'E1', 'Giulia', :'store_id' from ids where k = 'A' returning id \gset emp_
select id as tpl_id from shift_templates where name = 'Mattina' \gset
select save_draft((select v from ids where k = 'A'), '10000000-0000-0000-0000-000000000001', '2026-12-14', 1, 'test',
  json_build_array(json_build_object('id', gen_random_uuid(), 'empId', :'emp_id', 'storeId', :'store_id', 'date', '2026-12-14',
    'templateId', :'tpl_id', 'start', 540, 'end', 900, 'kind', 'required'))::jsonb);
select pg_temp.ok((select count(*) from shifts) = 1, 'bozza salvata con un turno');
select pg_temp.fails(format('insert into shifts (company_id, schedule_id, employee_id, store_id, date, template_id, start_min, end_min, kind)
  values (%L, %L, %L, %L, %L, %L, 540, 900, %L)', (select v from ids where k = 'A'), '10000000-0000-0000-0000-000000000001', :'empb_id', :'store_id', '2026-12-15', :'tpl_id', 'required'),
  'turno con una persona di un''altra azienda');
select pg_temp.fails('update schedules set status = ''pubblicato''', 'pubblicare senza il controllo del server');
select pg_temp.fails('select finalize_publish(''10000000-0000-0000-0000-000000000001'', auth.uid(), ''x'', ''{}'', ''{}'')', 'un utente chiama finalize_publish');
reset role;

-- Carol (azienda B) non vede né modifica nulla di A.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.ok((select count(*) from stores) = 1, 'Carol vede solo il proprio negozio');
select pg_temp.ok((select count(*) from schedules) = 0, 'Carol non vede i piani di A');
select pg_temp.ok((select count(*) from company_members((select v from ids where k = 'A'))) = 0, 'Carol non vede i membri di A');
update stores set name = 'Rubato' where code = 'CEN';
select pg_temp.fails(format('insert into employees (company_id, code, first_name) values (%L, %L, %L)', (select v from ids where k = 'A'), 'X', 'Intruso'), 'inserire una persona in A');
select pg_temp.fails(format('select save_draft(%L, gen_random_uuid(), %L, 9, null, %L)', (select v from ids where k = 'A'), '2026-12-21', '[]'), 'creare un piano in A');
select pg_temp.fails(format('insert into memberships (company_id, user_id, role) values (%L, auth.uid(), %L)', (select v from ids where k = 'A'), 'amministratore'), 'aggiungersi ad A');
update employees set email = 'carol@example.com', access_role = 'amministratore' where code = 'E1' and company_id = (select v from ids where k = 'A');
select pg_temp.ok(claim_access() = 0 and (select count(*) from my_memberships()) = 1, 'Carol non si dà accesso ad A scrivendo la sua email su una persona di A');
reset role;
select pg_temp.ok((select name from stores where code = 'CEN') = 'Centro', 'l''aggiornamento di Carol non ha toccato A');

-- Alice dà accesso a Bob scrivendo la sua email nella sua scheda: l'account già registrato si collega da solo.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into employees (company_id, code, first_name, email, access_role) select v, 'E2', 'Bob', ' Bob@Example.com ', 'pianificatore' from ids where k = 'A';
select pg_temp.ok((select email from employees where code = 'E2') = 'bob@example.com', 'email salvata in minuscolo e senza spazi');
select pg_temp.ok((select count(*) from company_members((select v from ids where k = 'A'))) = 2, 'Bob compare tra i membri');
insert into employees (company_id, code, first_name, email, access_role) select v, 'E3', 'Nadia', 'nadia@example.com', 'dipendente' from ids where k = 'A';
select pg_temp.ok((select count(*) from company_members((select v from ids where k = 'A'))) = 2, 'una persona non ancora registrata non crea nessun accesso');
select pg_temp.fails(format('insert into employees (company_id, code, first_name, email) values (%L, %L, %L, %L)', (select v from ids where k = 'A'), 'E4', 'Doppia', 'NADIA@example.com'), 'due persone con la stessa email');
select pg_temp.fails(format('insert into employees (company_id, code, first_name, email) values (%L, %L, %L, %L)', (select v from ids where k = 'A'), 'E4', 'Errata', 'non-una-email'), 'email non valida');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
update stores set overlap_days = '{"1": true}';
select pg_temp.ok((select overlap_days from stores) = '{"1": true}', 'il pianificatore gestisce le compresenze');
select pg_temp.fails('update stores set name = ''Nuovo nome''', 'il pianificatore rinomina un negozio');
update employees set weeks = '{"2026-12-14": {"target": 1440}}' where code = 'E1';
select pg_temp.ok((select weeks from employees where code = 'E1') ? '2026-12-14', 'il pianificatore cambia il target della settimana');
select pg_temp.fails('update employees set access_role = ''amministratore'' where code = ''E2''', 'il pianificatore si promuove amministratore');
select pg_temp.fails('update employees set email = ''altro@example.com'' where code = ''E1''', 'il pianificatore cambia l''email di una persona');
select pg_temp.fails('update employees set limits = ''{"maxShifts": {"enabled": true, "value": 1}}''', 'il pianificatore cambia i limiti');
select pg_temp.fails(format('insert into shift_templates (company_id, name, start_min, end_min, type) values (%L, %L, 0, 60, %L)', (select v from ids where k = 'A'), 'Notte', 'custom'), 'il pianificatore crea una fascia');
select pg_temp.fails(format('insert into authorizations (company_id, employee_id, week_start, exception_type, target_minutes, reason) values (%L, %L, %L, %L, 2340, %L)',
  (select v from ids where k = 'A'), :'emp_id', '2026-12-14', 'turno parziale', 'x'), 'il pianificatore autorizza 39 ore');
reset role;

-- Eccezione 39 ore: solo amministratore, motivazione obbligatoria, autore registrato dal server.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.fails(format('insert into authorizations (company_id, employee_id, week_start, exception_type, target_minutes, reason) values (%L, %L, %L, %L, 2340, %L)',
  (select v from ids where k = 'A'), :'emp_id', '2026-12-14', 'turno parziale', '  '), 'autorizzazione senza motivazione');
insert into authorizations (company_id, employee_id, week_start, exception_type, target_minutes, reason, approved_by)
  select v, :'emp_id', '2026-12-14', 'turno parziale', 2340, 'Inventario', '00000000-0000-0000-0000-00000000000b' from ids where k = 'A';
select pg_temp.ok((select approved_by from authorizations) = '00000000-0000-0000-0000-00000000000a', 'l''autore dell''autorizzazione lo decide il server');
reset role;

-- Pubblicazione tramite servizio; poi la versione è immutabile.
select pg_temp.as_service();
select finalize_publish('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'alice@example.com', '{}', '[]');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.ok((select status from schedules) = 'pubblicato', 'piano pubblicato');
select pg_temp.fails('update shifts set locked = true', 'modificare un turno pubblicato');
select pg_temp.fails('delete from shifts', 'eliminare turni pubblicati');
select pg_temp.fails('update schedules set algorithm = ''x''', 'modificare una versione pubblicata');
select pg_temp.fails('delete from schedules', 'eliminare una versione pubblicata');
select save_draft((select v from ids where k = 'A'), '10000000-0000-0000-0000-000000000002', '2026-12-14', 2, null, '[]');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.fails(format('delete from shift_templates where id = %L', :'tpl_id'), 'eliminare una fascia usata in un piano pubblicato');
reset role;
select pg_temp.as_service();
select finalize_publish('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'bob@example.com', '{}', '[]');
reset role;
select pg_temp.ok((select string_agg(version || ':' || status, ',' order by version) from schedules where company_id = (select v from ids where k = 'A')) = '1:sostituito,2:pubblicato', 'la nuova pubblicazione sostituisce la precedente');
select pg_temp.ok((select count(*) from audit where action like '%pubblicata v2') = 1, 'pubblicazione registrata nel registro');

-- Dipendente: Dave è collegato a Giulia. Legge solo i turni pubblicati tramite published_roster.
insert into auth.users values ('00000000-0000-0000-0000-00000000000d', 'dave@example.com');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update employees set email = 'dave@example.com', access_role = 'dipendente' where id = :'emp_id';
update employees set email = 'dave@example.com', access_role = 'dipendente' where id = :'empb_id';
select pg_temp.ok((select email from employees where id = :'empb_id') is null, 'Alice non tocca una persona di un''altra azienda');
select pg_temp.ok((select employee_id from company_members((select v from ids where k = 'A')) where email = 'dave@example.com') = :'emp_id', 'l''amministratore vede a chi è collegato il dipendente');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.ok((select role from my_memberships()) = 'dipendente', 'il dipendente vede la sua azienda e il suo ruolo');
select pg_temp.ok((select count(*) from companies) + (select count(*) from stores) + (select count(*) from employees) + (select count(*) from schedules)
  + (select count(*) from shifts) + (select count(*) from memberships) + (select count(*) from audit) + (select count(*) from authorizations) = 0,
  'il dipendente non legge direttamente nessuna tabella');
select published_roster((select v from ids where k = 'A')) as r \gset
select pg_temp.ok((:'r'::jsonb ->> 'me')::uuid = :'emp_id', 'published_roster indica la persona collegata');
select pg_temp.ok(jsonb_array_length(:'r'::jsonb -> 'schedules') = 1 and (:'r'::jsonb #>> '{schedules,0,version}') = '2', 'il dipendente vede solo la versione pubblicata, non la bozza');
select pg_temp.ok(not (:'r'::jsonb #> '{employees,0}') ? 'weeks' and not (:'r'::jsonb #> '{employees,0}') ? 'limits' and not (:'r'::jsonb #> '{employees,0}') ? 'availability', 'nessuna ora obiettivo, disponibilità o limite degli altri');
select pg_temp.fails(format('select published_roster(%L)', (select v from ids where k = 'B')), 'il dipendente legge un''altra azienda');
select pg_temp.fails(format('select save_draft(%L, gen_random_uuid(), %L, 9, null, %L)', (select v from ids where k = 'A'), '2026-12-28', '[]'), 'il dipendente crea una bozza');
update employees set access_role = 'amministratore' where id = :'emp_id';
select pg_temp.ok((select role from my_memberships()) = 'dipendente', 'il dipendente non si cambia il ruolo');
select pg_temp.ok((select count(*) from company_members((select v from ids where k = 'A'))) = 0, 'il dipendente non vede gli utenti');
update stores set name = 'X';
update employees set first_name = 'X';
reset role;
select pg_temp.ok((select name from stores where code = 'CEN') = 'Centro' and (select first_name from employees where id = :'emp_id') = 'Giulia', 'le modifiche del dipendente non toccano nulla');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.fails(format('select published_roster(%L)', (select v from ids where k = 'A')), 'un''altra azienda legge i turni pubblicati di A');
reset role;

-- Pubblicazione di un solo negozio: per ogni negozio vale la versione più recente che lo comprende.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into stores (company_id, code, name) select v, 'NOR', 'Nord' from ids where k = 'A' returning id \gset nord_
select save_draft((select v from ids where k = 'A'), '10000000-0000-0000-0000-000000000031', '2026-12-21', 1, null, jsonb_build_array(
  jsonb_build_object('id', gen_random_uuid(), 'empId', :'emp_id', 'storeId', :'store_id', 'date', '2026-12-21', 'templateId', :'tpl_id', 'start', 540, 'end', 900, 'kind', 'required'),
  jsonb_build_object('id', gen_random_uuid(), 'empId', :'emp_id', 'storeId', :'nord_id', 'date', '2026-12-22', 'templateId', :'tpl_id', 'start', 540, 'end', 900, 'kind', 'required')));
reset role;
select pg_temp.as_service();
select pg_temp.fails(format('select finalize_publish(%L, %L, %L, %L, %L, array[%L]::uuid[])', '10000000-0000-0000-0000-000000000031', '00000000-0000-0000-0000-00000000000a', 'a', '{}', '[]', :'storeb_id'), 'pubblicare un negozio di un''altra azienda');
select finalize_publish('10000000-0000-0000-0000-000000000031', '00000000-0000-0000-0000-00000000000a', 'alice@example.com', '{}', '[]', array[:'store_id']::uuid[]);
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select save_draft((select v from ids where k = 'A'), '10000000-0000-0000-0000-000000000032', '2026-12-21', 2, null, jsonb_build_array(
  jsonb_build_object('id', gen_random_uuid(), 'empId', :'emp_id', 'storeId', :'store_id', 'date', '2026-12-21', 'templateId', :'tpl_id', 'start', 900, 'end', 1260, 'kind', 'required'),
  jsonb_build_object('id', gen_random_uuid(), 'empId', :'emp_id', 'storeId', :'nord_id', 'date', '2026-12-22', 'templateId', :'tpl_id', 'start', 600, 'end', 960, 'kind', 'required')));
reset role;
select pg_temp.as_service();
select finalize_publish('10000000-0000-0000-0000-000000000032', '00000000-0000-0000-0000-00000000000a', 'alice@example.com', '{}', '[]', array[:'nord_id']::uuid[]);
reset role;
select pg_temp.ok((select string_agg(version || ':' || status, ',' order by version) from schedules where week_start = '2026-12-21') = '1:pubblicato,2:pubblicato', 'pubblicare Nord non ritira la versione di Centro');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select published_roster((select v from ids where k = 'A')) as r2 \gset
select pg_temp.ok((select string_agg((x ->> 'start_min') || '@' || (x ->> 'store_id' = :'store_id')::text, ',' order by x ->> 'date')
  from jsonb_array_elements(:'r2'::jsonb -> 'schedules') w, jsonb_array_elements(w -> 'shifts') x where w ->> 'week_start' = '2026-12-21') = '540@true,600@false',
  'il dipendente vede Centro dalla v1 e Nord dalla v2');
reset role;
select pg_temp.ok((select count(*) from audit where action like '%(solo Nord)') = 1, 'nel registro la pubblicazione di un solo negozio');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select save_draft((select v from ids where k = 'A'), '10000000-0000-0000-0000-000000000033', '2026-12-21', 3, null, '[]');
reset role;
select pg_temp.as_service();
select finalize_publish('10000000-0000-0000-0000-000000000033', '00000000-0000-0000-0000-00000000000a', 'alice@example.com', '{}', '[]');
reset role;
select pg_temp.ok((select string_agg(version || ':' || status, ',' order by version) from schedules where week_start = '2026-12-21') = '1:sostituito,2:sostituito,3:pubblicato', 'pubblicare tutti i negozi ritira le versioni precedenti');

-- Pubblicazione mensile: una settimana a cavallo di due mesi pubblica solo i giorni del mese.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select save_draft((select v from ids where k = 'A'), '10000000-0000-0000-0000-000000000041', '2026-12-28', 1, null, jsonb_build_array(
  jsonb_build_object('id', gen_random_uuid(), 'empId', :'emp_id', 'storeId', :'store_id', 'date', '2026-12-31', 'templateId', :'tpl_id', 'start', 540, 'end', 900, 'kind', 'required'),
  jsonb_build_object('id', gen_random_uuid(), 'empId', :'emp_id', 'storeId', :'store_id', 'date', '2027-01-02', 'templateId', :'tpl_id', 'start', 540, 'end', 900, 'kind', 'required')));
reset role;
select pg_temp.as_service();
select pg_temp.fails('select finalize_publish(''10000000-0000-0000-0000-000000000041'', ''00000000-0000-0000-0000-00000000000a'', ''a'', ''{}'', ''[]'', null, ''2027-02-01'', ''2027-02-28'')', 'pubblicare giorni fuori dalla settimana');
select finalize_publish('10000000-0000-0000-0000-000000000041', '00000000-0000-0000-0000-00000000000a', 'alice@example.com', '{}', '[]', null, '2026-12-01', '2026-12-31');
reset role;
select pg_temp.ok((select published_from::text || ' ' || published_to::text from schedules where id = '10000000-0000-0000-0000-000000000041') = '2026-12-28 2026-12-31', 'registrati i giorni pubblicati');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select published_roster((select v from ids where k = 'A')) as r3 \gset
select pg_temp.ok((select string_agg(x ->> 'date', ',') from jsonb_array_elements(:'r3'::jsonb -> 'schedules') w, jsonb_array_elements(w -> 'shifts') x
  where w ->> 'week_start' = '2026-12-28') = '2026-12-31', 'il dipendente vede solo i giorni di dicembre');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select save_draft((select v from ids where k = 'A'), '10000000-0000-0000-0000-000000000042', '2026-12-28', 2, null, jsonb_build_array(
  jsonb_build_object('id', gen_random_uuid(), 'empId', :'emp_id', 'storeId', :'store_id', 'date', '2026-12-31', 'templateId', :'tpl_id', 'start', 900, 'end', 1260, 'kind', 'required'),
  jsonb_build_object('id', gen_random_uuid(), 'empId', :'emp_id', 'storeId', :'store_id', 'date', '2027-01-02', 'templateId', :'tpl_id', 'start', 540, 'end', 900, 'kind', 'required')));
reset role;
select pg_temp.as_service();
select finalize_publish('10000000-0000-0000-0000-000000000042', '00000000-0000-0000-0000-00000000000a', 'alice@example.com', '{}', '[]', null, '2027-01-01', '2027-01-31');
reset role;
select pg_temp.ok((select string_agg(version || ':' || status, ',' order by version) from schedules where week_start = '2026-12-28') = '1:pubblicato,2:pubblicato', 'pubblicare gennaio non ritira dicembre');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select published_roster((select v from ids where k = 'A')) as r4 \gset
select pg_temp.ok((select string_agg((x ->> 'date') || '@' || (x ->> 'start_min'), ',' order by x ->> 'date') from jsonb_array_elements(:'r4'::jsonb -> 'schedules') w, jsonb_array_elements(w -> 'shifts') x
  where w ->> 'week_start' = '2026-12-28') = '2026-12-31@540,2027-01-02@540', 'dicembre dalla v1 (anche se la v2 lo cambia), gennaio dalla v2');
reset role;

-- Anonimo: nessun accesso.
select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
select pg_temp.fails('select * from companies', 'accesso anonimo');
select pg_temp.fails(format('select published_roster(%L)', (select v from ids where k = 'A')), 'accesso anonimo ai turni pubblicati');
reset role;



-- Account che non corrispondono a nessuna persona, account non confermati, cambi di email.
insert into auth.users values ('00000000-0000-0000-0000-00000000000e', 'erin@example.com');
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000000f', 'nadia@example.com', null);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
select pg_temp.ok(claim_access() = 0 and (select count(*) from my_memberships()) = 0, 'un account senza persona non entra in nessuna azienda');
select pg_temp.ok(not can_create_company(), 'con la registrazione chiusa non può creare un''azienda');
select pg_temp.fails('select create_company(''Abusiva'', ''{}'', ''[]'')', 'creare un''azienda con la registrazione chiusa');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000f');
select pg_temp.ok(claim_access() = 0 and (select count(*) from my_memberships()) = 0, 'un''email non confermata non si collega');
reset role;
update auth.users set email_confirmed_at = now() where id = '00000000-0000-0000-0000-00000000000f';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000f');
select pg_temp.ok(claim_access() = 1, 'claim_access collega una persona');
select pg_temp.ok((select role from my_memberships()) = 'dipendente', 'confermata l''email, Nadia entra come dipendente collegata alla sua scheda');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok(can_create_company(), 'un amministratore può creare un''altra azienda');
update employees set email = 'nadia.nuova@example.com' where code = 'E3';
select pg_temp.ok((select count(*) from company_members((select v from ids where k = 'A')) where email = 'nadia@example.com') = 0, 'cambiata l''email, il vecchio account perde l''accesso');
update employees set access_role = null where code = 'E2';
select pg_temp.ok((select count(*) from company_members((select v from ids where k = 'A')) where email = 'bob@example.com') = 0, 'tolto l''accesso, Bob non è più membro');
update employees set access_role = 'pianificatore' where code = 'E2';
select pg_temp.ok((select role from company_members((select v from ids where k = 'A')) where email = 'bob@example.com') = 'pianificatore', 'ridato l''accesso, Bob rientra subito');
insert into employees (company_id, code, first_name, email, access_role) select v, 'E9', 'Alice', 'alice@example.com', 'amministratore' from ids where k = 'A';
select pg_temp.ok((select employee_id from memberships where user_id = auth.uid() and company_id = (select v from ids where k = 'A')) is not null, 'Alice collegata alla sua scheda');
select pg_temp.fails('update employees set access_role = ''dipendente'' where code = ''E9''', 'togliersi il ruolo di amministratore');
select pg_temp.fails('update employees set email = null where code = ''E9''', 'togliersi l''accesso da soli');
reset role;
select pg_temp.ok((hook_before_user_created('{"user":{"email":"Erin@example.com"}}') ? 'error'), 'la registrazione di un''email sconosciuta viene respinta');
select pg_temp.ok(not (hook_before_user_created('{"user":{"email":"Bob@Example.com"}}') ? 'error'), 'la registrazione di un''email prevista passa');
update platform_settings set open_signup = true;
select pg_temp.ok(not (hook_before_user_created('{"user":{"email":"erin@example.com"}}') ? 'error'), 'con la registrazione aperta passa chiunque');

-- Doppio turno forzato: solo un amministratore può segnarlo; un pianificatore che risalva la bozza non lo perde.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select save_draft((select v from ids where k = 'A'), '10000000-0000-0000-0000-000000000091', '2027-01-04', 1, null, jsonb_build_array(
  jsonb_build_object('id', gen_random_uuid(), 'empId', :'emp_id', 'storeId', :'store_id', 'date', '2027-01-04', 'templateId', :'tpl_id', 'start', 540, 'end', 900, 'kind', 'required'),
  jsonb_build_object('id', gen_random_uuid(), 'empId', :'emp_id', 'storeId', :'nord_id', 'date', '2027-01-04', 'templateId', :'tpl_id', 'start', 900, 'end', 1260, 'kind', 'extra', 'forced', true)));
select pg_temp.ok((select count(*) from shifts where schedule_id = '10000000-0000-0000-0000-000000000091' and forced) = 1, 'l''amministratore forza un doppio turno');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select save_draft((select v from ids where k = 'A'), '10000000-0000-0000-0000-000000000091', '2027-01-04', 1, null, jsonb_build_array(
  jsonb_build_object('id', gen_random_uuid(), 'empId', :'emp_id', 'storeId', :'store_id', 'date', '2027-01-04', 'templateId', :'tpl_id', 'start', 540, 'end', 900, 'kind', 'required'),
  jsonb_build_object('id', gen_random_uuid(), 'empId', :'emp_id', 'storeId', :'nord_id', 'date', '2027-01-04', 'templateId', :'tpl_id', 'start', 900, 'end', 1260, 'kind', 'extra', 'forced', true)));
select pg_temp.ok((select count(*) from shifts where schedule_id = '10000000-0000-0000-0000-000000000091') = 2
  and (select count(*) from shifts where schedule_id = '10000000-0000-0000-0000-000000000091' and forced) = 1, 'il pianificatore risalva la bozza: il doppio turno forzato resta');
select save_draft((select v from ids where k = 'A'), '10000000-0000-0000-0000-000000000091', '2027-01-04', 1, null, jsonb_build_array(
  jsonb_build_object('id', gen_random_uuid(), 'empId', :'emp_id', 'storeId', :'store_id', 'date', '2027-01-04', 'templateId', :'tpl_id', 'start', 540, 'end', 900, 'kind', 'required'),
  jsonb_build_object('id', gen_random_uuid(), 'empId', :'emp_id', 'storeId', :'nord_id', 'date', '2027-01-05', 'templateId', :'tpl_id', 'start', 900, 'end', 1260, 'kind', 'extra', 'forced', true)));
select pg_temp.ok((select count(*) from shifts where schedule_id = '10000000-0000-0000-0000-000000000091' and forced) = 0, 'un pianificatore non può forzare un doppio turno');
select pg_temp.ok((select count(*) from shifts where schedule_id = '10000000-0000-0000-0000-000000000091') = 2, 'la bozza resta con i suoi due turni');
reset role;

-- Azienda di prova: solo lì si svuota il calendario o si elimina l'azienda.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.fails(format('select clear_test_calendar(%L)', (select v from ids where k = 'A')), 'svuotare il calendario di un''azienda vera');
select pg_temp.fails(format('select delete_test_company(%L)', (select v from ids where k = 'A')), 'eliminare un''azienda vera');
select pg_temp.fails(format('update companies set settings = settings || %L where id = %L', '{"isTest":true}', (select v from ids where k = 'A')), 'rendere di prova un''azienda vera');
insert into ids select 'T', create_company('Aurora (prova)', '{"opening":{},"isTest":true}', '[{"name":"Mattina","start":540,"end":900,"type":"standard"}]');
insert into stores (company_id, code, name) select v, 'CEN', 'Centro' from ids where k = 'T' returning id \gset tst_
insert into employees (company_id, code, first_name) select v, 'E1', 'Giulia' from ids where k = 'T' returning id \gset tem_
select id as ttpl_id from shift_templates where company_id = (select v from ids where k = 'T') \gset
select save_draft((select v from ids where k = 'T'), '10000000-0000-0000-0000-0000000000a1', '2027-01-04', 1, null, jsonb_build_array(
  jsonb_build_object('id', gen_random_uuid(), 'empId', :'tem_id', 'storeId', :'tst_id', 'date', '2027-01-04', 'templateId', :'ttpl_id', 'start', 540, 'end', 900, 'kind', 'required')));
reset role;
select pg_temp.as_service();
select finalize_publish('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000000a', 'alice@example.com', '{}', '[]');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select set_config('turnochiaro.wipe', 'on', false);
select pg_temp.fails('delete from schedules where id = ''10000000-0000-0000-0000-0000000000a1''', 'cancellare una versione pubblicata fingendo la cancellazione di prova');
select set_config('turnochiaro.wipe', 'off', false);
select clear_test_calendar((select v from ids where k = 'T'));
select pg_temp.ok((select count(*) from schedules where company_id = (select v from ids where k = 'T')) = 0, 'calendario di prova svuotato, versioni pubblicate comprese');
select pg_temp.ok((select count(*) from stores where company_id = (select v from ids where k = 'T')) = 1, 'svuotando il calendario restano negozi e persone');
select pg_temp.ok((select count(*) from schedules where company_id = (select v from ids where k = 'A')) > 0, 'l''azienda vera non è toccata');
select delete_test_company((select v from ids where k = 'T'));
select pg_temp.ok((select count(*) from companies where id = (select v from ids where k = 'T')) = 0, 'azienda di prova eliminata');
reset role;
select pg_temp.ok((select count(*) from employees where company_id = (select v from ids where k = 'T')) = 0 and (select count(*) from audit where company_id = (select v from ids where k = 'T')) = 0, 'nessun dato dell''azienda di prova rimasto');

-- Pubblicazione provvisoria: il flag e le caselle aperte arrivano al dipendente.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select save_draft((select v from ids where k = 'A'), '10000000-0000-0000-0000-0000000000c1', '2027-02-01', 1, null, jsonb_build_array(
  jsonb_build_object('id', gen_random_uuid(), 'empId', :'emp_id', 'storeId', :'store_id', 'date', '2027-02-01', 'templateId', :'tpl_id', 'start', 540, 'end', 900, 'kind', 'required')));
reset role;
select pg_temp.as_service();
select finalize_publish('10000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-00000000000a', 'alice@example.com', '{}', '[]', null, null, null, true,
  jsonb_build_array(jsonb_build_object('store_id', :'store_id', 'date', '2027-02-02', 'template_id', :'tpl_id', 'start', 900, 'end', 1260, 'overlap', false)), 'inventario');
reset role;
select pg_temp.ok((select provisional and forced_reason = 'inventario' and jsonb_array_length(open_issues) = 1 from schedules where id = '10000000-0000-0000-0000-0000000000c1'), 'pubblicazione provvisoria registrata');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok((select (w->>'provisional')::boolean and jsonb_array_length(w->'open') = 1 and (w->'open'->0->>'date') = '2027-02-02'
  from jsonb_array_elements(published_roster((select v from ids where k = 'A'))->'schedules') w where w->>'week_start' = '2027-02-01'), 'il roster mostra provvisorio e casella aperta');
select pg_temp.ok((select not (w->>'provisional')::boolean from jsonb_array_elements(published_roster((select v from ids where k = 'A'))->'schedules') w where w->>'week_start' = '2026-12-21' limit 1) is not false, 'le altre settimane non sono provvisorie');
reset role;

-- Colore delle persone: solo l'amministratore lo imposta, valori validi, visibile nel roster.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update employees set color = '#d92d3a' where code = 'E1' and company_id = (select v from ids where k = 'A');
select pg_temp.ok((select color from employees where code = 'E1' and company_id = (select v from ids where k = 'A')) = '#d92d3a', 'l''amministratore imposta il colore');
select pg_temp.fails('update employees set color = ''rosso'' where code = ''E1''', 'colore non valido');
select pg_temp.ok((select e->>'color' from jsonb_array_elements(published_roster((select v from ids where k = 'A'))->'employees') e where e->>'first_name' = 'Giulia') = '#d92d3a', 'il roster porta il colore');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.fails('update employees set color = ''#112233'' where code = ''E1''', 'il pianificatore cambia il colore');
reset role;

-- Eccezioni revocabili: solo un amministratore, solo da approvata a revocata, nient'altro cambia.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into authorizations (company_id, employee_id, week_start, exception_type, target_minutes, template_ids, reason)
  select v, :'emp_id', '2027-03-01', 'eccezione', 2040, '[]', 'prova revoca' from ids where k = 'A';
select pg_temp.fails('update authorizations set reason = ''altro'' where reason = ''prova revoca''', 'cambiare il motivo di un''eccezione');
select pg_temp.fails('update authorizations set target_minutes = 3000 where reason = ''prova revoca''', 'cambiare le ore di un''eccezione');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
update authorizations set status = 'revocata' where reason = 'prova revoca';
select pg_temp.ok((select count(*) from authorizations where reason = 'prova revoca' and status = 'approvata') = 1, 'il pianificatore non revoca');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update authorizations set status = 'revocata' where reason = 'prova revoca';
select pg_temp.ok((select status from authorizations where reason = 'prova revoca') = 'revocata', 'l''amministratore revoca l''eccezione');
select pg_temp.fails('update authorizations set status = ''approvata'' where reason = ''prova revoca''', 'riapprovare una revocata');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.ok((select count(*) from authorizations where reason = 'prova revoca') = 0, 'un''altra azienda non la vede');
reset role;

-- Assenze: le scrivono sia l'amministratore sia il pianificatore; il resto della scheda no; un'altra azienda non le vede.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
update employees set absences = '[{"id":"a1","from":"2027-01-10","to":"2027-01-15","kind":"ferie","note":""}]' where code = 'E1' and company_id = (select v from ids where k = 'A');
select pg_temp.ok((select jsonb_array_length(absences) from employees where code = 'E1' and company_id = (select v from ids where k = 'A')) = 1, 'il pianificatore registra un''assenza');
select pg_temp.fails('update employees set absences = ''{"x":1}'' where code = ''E1''', 'assenze che non sono un elenco');
select pg_temp.fails('update employees set first_name = ''Altro'' where code = ''E1''', 'il pianificatore cambia l''anagrafica insieme alle assenze');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update employees set first_name = 'Rinominata', last_name = 'Di Prova' where code = 'E1' and company_id = (select v from ids where k = 'A');
select pg_temp.ok((select first_name || ' ' || last_name from employees where code = 'E1' and company_id = (select v from ids where k = 'A')) = 'Rinominata Di Prova', 'l''amministratore cambia nome e cognome');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.ok((select count(*) from employees where absences <> '[]') = 0, 'un''altra azienda non vede le assenze');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok(not (published_roster((select v from ids where k = 'A'))::text like '%ferie%'), 'il roster dei dipendenti non contiene le assenze');
reset role;

-- Preferenze di disponibilità: le scrivono amministratore e pianificatore, sono un oggetto, i dipendenti non le ricevono.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
update employees set preferences = '{"5":{"M":"no","P":"no"}}' where code = 'E1' and company_id = (select v from ids where k = 'A');
select pg_temp.ok((select preferences->'5'->>'M' from employees where code = 'E1' and company_id = (select v from ids where k = 'A')) = 'no', 'il pianificatore imposta una preferenza');
select pg_temp.fails('update employees set preferences = ''[1]'' where code = ''E1''', 'preferenze che non sono un oggetto');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok(not (published_roster((select v from ids where k = 'A'))::text like '%meglio%' or published_roster((select v from ids where k = 'A'))::text like '%"preferences"%'), 'il roster dei dipendenti non contiene le preferenze');
reset role;

-- Scartare tutte le bozze: pianificatore e amministratore; le versioni pubblicate restano; un dipendente o un'altra azienda no.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.fails(format('select discard_drafts(%L)', (select v from ids where k = 'A')), 'scartare le bozze di un''altra azienda');
reset role;
select pg_temp.ok((select count(*) from schedules where company_id = (select v from ids where k = 'A') and status = 'bozza') > 0, 'ci sono bozze da scartare') ;
select count(*) as pub_before from schedules where company_id = (select v from ids where k = 'A') and status <> 'bozza' \gset
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select save_draft((select v from ids where k = 'A'), '10000000-0000-0000-0000-0000000000b1', '2026-11-30', 1, null, '[]');
select discard_drafts((select v from ids where k = 'A'), '2027-01-01');
select pg_temp.ok((select count(*) from schedules where company_id = (select v from ids where k = 'A') and status = 'bozza' and week_start < '2027-01-01') > 0
  and (select count(*) from schedules where company_id = (select v from ids where k = 'A') and status = 'bozza' and week_start >= '2027-01-01') = 0, 'solo da una data in poi: le bozze precedenti restano');
select discard_drafts((select v from ids where k = 'A'));
reset role;
select pg_temp.ok((select count(*) from schedules where company_id = (select v from ids where k = 'A') and status = 'bozza') = 0, 'il pianificatore scarta tutte le bozze');
select pg_temp.ok((select count(*) from schedules where company_id = (select v from ids where k = 'A') and status <> 'bozza') = :pub_before, 'le versioni pubblicate restano');

-- Svuotare il calendario dell'azienda vera: solo un amministratore.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.fails(format('select clear_calendar(%L)', (select v from ids where k = 'A')), 'un pianificatore svuota il calendario');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.fails(format('select clear_calendar(%L)', (select v from ids where k = 'A')), 'svuotare il calendario di un''altra azienda');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select clear_calendar((select v from ids where k = 'A'));
select pg_temp.ok((select count(*) from schedules where company_id = (select v from ids where k = 'A')) = 0, 'l''amministratore svuota il calendario dell''azienda vera, versioni pubblicate comprese');
select pg_temp.ok((select count(*) from stores where company_id = (select v from ids where k = 'A')) > 0, 'negozi e persone restano');
reset role;
select pg_temp.ok((select count(*) from schedules where company_id = (select v from ids where k = 'B')) >= 0 and (select count(*) from companies where id = (select v from ids where k = 'A')) = 1, 'l''azienda resta');

-- ---------- Richieste di ferie e permessi, notifiche ----------
-- Bozza con un turno di Giulia il 2 febbraio: la richiesta approvata deve segnalare il conflitto.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select save_draft((select v from ids where k = 'A'), '10000000-0000-0000-0000-000000000041', '2027-02-01', 1, null, jsonb_build_array(
  jsonb_build_object('id', gen_random_uuid(), 'empId', :'emp_id', 'storeId', :'store_id', 'date', '2027-02-02', 'templateId', :'tpl_id', 'start', 540, 'end', 900, 'kind', 'required')));
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select request_leave((select v from ids where k = 'A'), '2027-02-01', '2027-02-05', 'ferie', 'Vacanza') as lv \gset
select pg_temp.ok((select count(*) from leave_requests where company_id = (select v from ids where k = 'A')) = 1, 'la dipendente vede la sua richiesta');
select pg_temp.fails(format('select request_leave(%L, %L, %L, %L)', (select v from ids where k = 'A'), '2027-02-03', '2027-02-08', 'permesso'), 'richiesta che si sovrappone a un''altra');
select pg_temp.fails(format('select request_leave(%L, %L, %L, %L)', (select v from ids where k = 'A'), '2027-03-05', '2027-03-01', 'ferie'), 'richiesta con le date al contrario');
select pg_temp.fails(format('select request_leave(%L, %L, %L, %L)', (select v from ids where k = 'A'), '2027-03-01', '2027-03-05', 'malattia'), 'tipo di richiesta non valido');
select pg_temp.fails(format('select request_leave(%L, %L, %L, %L)', (select v from ids where k = 'A'), '2027-03-01', '2028-03-05', 'ferie'), 'periodo troppo lungo');
select pg_temp.fails(format('insert into leave_requests (company_id, employee_id, from_date, to_date, kind, requested_by) values (%L, %L, %L, %L, %L, %L)', (select v from ids where k = 'A'), :'emp_id', '2027-04-01', '2027-04-02', 'ferie', '00000000-0000-0000-0000-00000000000d'), 'scrivere una richiesta senza passare dalla funzione');
select pg_temp.fails(format('update leave_requests set status = %L', 'approvata'), 'la dipendente approva da sola');
select pg_temp.fails(format('select decide_leave(%L, true)', :'lv'), 'la dipendente decide una richiesta');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.ok((select count(*) from leave_requests where company_id = (select v from ids where k = 'A')) = 0, 'un''altra azienda non vede le richieste');
select pg_temp.fails(format('select decide_leave(%L, true)', :'lv'), 'un''altra azienda decide la richiesta');
select pg_temp.fails(format('select request_leave(%L, %L, %L, %L)', (select v from ids where k = 'A'), '2027-03-01', '2027-03-02', 'ferie'), 'un account non collegato chiede ferie in A');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.ok((select count(*) from leave_requests) = 1, 'il pianificatore vede la richiesta');
select pg_temp.ok((select count(*) from notifications where kind = 'richiesta-nuova') = 1, 'il pianificatore riceve l''avviso di nuova richiesta');
select decide_leave(:'lv', true, 'Buone vacanze') as dec \gset
select pg_temp.ok((:'dec'::jsonb ->> 'conflicts')::int = 1, 'l''approvazione segnala il turno già presente in quei giorni');
select pg_temp.ok((select absences from employees where id = :'emp_id') @> '[{"kind": "ferie", "from": "2027-02-01", "to": "2027-02-05"}]', 'la richiesta approvata diventa un''assenza della persona');
select pg_temp.fails(format('select decide_leave(%L, false)', :'lv'), 'decidere due volte la stessa richiesta');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.ok((select count(*) from notifications where kind = 'richiesta-decisa' and body like '%approvata%') = 1, 'la dipendente riceve l''esito');
select pg_temp.ok((select count(*) from notifications where kind = 'richiesta-nuova') = 0, 'la dipendente non riceve gli avvisi dei pianificatori');
select pg_temp.fails(format('select cancel_leave(%L)', :'lv'), 'annullare una richiesta già approvata');
select request_leave((select v from ids where k = 'A'), '2027-03-01', '2027-03-03', 'permesso', '') as lv2 \gset
select cancel_leave(:'lv2');
select pg_temp.ok((select status from leave_requests where id = :'lv2') = 'annullata', 'la dipendente annulla una richiesta in attesa');
select pg_temp.fails(format('select decide_leave(%L, true)', :'lv2'), 'decidere una richiesta annullata');
select pg_temp.ok((select count(*) from employees) = 0, 'la dipendente non legge le persone');
reset role;

-- Avvisi: si segnano come letti, mai altro; ognuno vede solo i propri.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.fails('update notifications set title = ''x''', 'cambiare il testo di un avviso');
select count(*) as unread from notifications where read_at is null \gset
update notifications set read_at = now();
select pg_temp.ok((select count(*) from notifications where read_at is null) = 0 and :unread > 0, 'la dipendente segna i suoi avvisi come letti');
select pg_temp.fails('update notifications set read_at = null', 'tornare indietro da «letto» a «da leggere»');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update notifications set read_at = now() where user_id = '00000000-0000-0000-0000-00000000000d';
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.ok((select count(*) from notifications) = 0, 'un''altra azienda non vede avvisi non suoi');
reset role;

-- Pubblicazione: avvisa chi ha turni nuovi; con la stessa «batch» le settimane si fondono in un solo avviso.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select save_draft((select v from ids where k = 'A'), '10000000-0000-0000-0000-000000000051', '2027-01-04', 1, null, jsonb_build_array(
  jsonb_build_object('id', gen_random_uuid(), 'empId', :'emp_id', 'storeId', :'store_id', 'date', '2027-01-04', 'templateId', :'tpl_id', 'start', 540, 'end', 900, 'kind', 'required'),
  jsonb_build_object('id', gen_random_uuid(), 'empId', :'emp_id', 'storeId', :'store_id', 'date', '2027-01-05', 'templateId', :'tpl_id', 'start', 540, 'end', 900, 'kind', 'required')));
select save_draft((select v from ids where k = 'A'), '10000000-0000-0000-0000-000000000052', '2027-01-11', 1, null, jsonb_build_array(
  jsonb_build_object('id', gen_random_uuid(), 'empId', :'emp_id', 'storeId', :'store_id', 'date', '2027-01-12', 'templateId', :'tpl_id', 'start', 540, 'end', 900, 'kind', 'required')));
select save_draft((select v from ids where k = 'A'), '10000000-0000-0000-0000-000000000053', '2027-01-18', 1, null, jsonb_build_array(
  jsonb_build_object('id', gen_random_uuid(), 'empId', :'emp_id', 'storeId', :'store_id', 'date', '2027-01-18', 'templateId', :'tpl_id', 'start', 540, 'end', 900, 'kind', 'required')));
reset role;
select pg_temp.as_service();
select finalize_publish('10000000-0000-0000-0000-000000000051', '00000000-0000-0000-0000-00000000000a', 'alice@example.com', '{}', '[]', null, null, null, false, '[]', null, true, 'batch-1');
select finalize_publish('10000000-0000-0000-0000-000000000052', '00000000-0000-0000-0000-00000000000a', 'alice@example.com', '{}', '[]', null, null, null, true, '[]', null, true, 'batch-1');
select finalize_publish('10000000-0000-0000-0000-000000000053', '00000000-0000-0000-0000-00000000000a', 'alice@example.com', '{}', '[]', null, null, null, false, '[]', null, false, null);
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.ok((select count(*) from notifications where batch = 'batch-1') = 1, 'due settimane pubblicate insieme: un solo avviso');
select pg_temp.ok((select kind || ':' || (ref ->> 'total') || ':' || (ref ->> 'provisional') from notifications where batch = 'batch-1') = 'orari-pubblicati:3:true', 'l''avviso somma i turni e segnala che gli orari sono provvisori');
select pg_temp.ok((select read_at from notifications where batch = 'batch-1') is null, 'l''avviso nuovo è da leggere');
select pg_temp.ok((select ref -> 'months' from notifications where batch = 'batch-1') = '["2027-01"]' and (select title from notifications where batch = 'batch-1') = 'Orari di gennaio pubblicati'
  and (select body from notifications where batch = 'batch-1') like 'Hai 3 turni.%', 'l''avviso dice il mese: «Orari di gennaio pubblicati»');
select pg_temp.ok((select count(*) from notifications where ref ->> 'week' = '2027-01-18') = 0, 'con «non avvisare» non parte nessun avviso');
reset role;
-- Ripubblicazione della prima settimana con un turno spostato (5 gennaio tolto, 6 gennaio nuovo).
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select save_draft((select v from ids where k = 'A'), '10000000-0000-0000-0000-000000000054', '2027-01-04', 2, null, jsonb_build_array(
  jsonb_build_object('id', gen_random_uuid(), 'empId', :'emp_id', 'storeId', :'store_id', 'date', '2027-01-04', 'templateId', :'tpl_id', 'start', 540, 'end', 900, 'kind', 'required'),
  jsonb_build_object('id', gen_random_uuid(), 'empId', :'emp_id', 'storeId', :'store_id', 'date', '2027-01-06', 'templateId', :'tpl_id', 'start', 540, 'end', 900, 'kind', 'required')));
reset role;
select pg_temp.as_service();
select finalize_publish('10000000-0000-0000-0000-000000000054', '00000000-0000-0000-0000-00000000000a', 'alice@example.com', '{}', '[]', null, null, null, false, '[]', null, true, 'batch-2');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.ok((select kind || ':' || (ref ->> 'added') || ':' || (ref ->> 'removed') from notifications where batch = 'batch-2') = 'orari-aggiornati:1:1', 'la ripubblicazione avvisa di 1 turno nuovo e 1 tolto');
reset role;
select pg_temp.ok((select count(*) from notifications where company_id = (select v from ids where k = 'A') and user_id <> '00000000-0000-0000-0000-00000000000d' and kind like 'orari-%') = 0, 'gli avvisi di pubblicazione vanno solo a chi ha un account collegato');

-- ---------- Notifiche sul telefono ----------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.fails('select count(*) from push_keys', 'un utente legge le chiavi del servizio');
select save_push_subscription('https://push.example.com/send/abc', repeat('p', 87), repeat('a', 22), 'iPhone');
select pg_temp.ok((select count(*) from push_subscriptions) = 1, 'il dispositivo registra la propria iscrizione');
select save_push_subscription('https://push.example.com/send/abc', repeat('q', 87), repeat('b', 22), 'iPhone 2');
select pg_temp.ok((select count(*) from push_subscriptions) = 1 and (select p256dh from push_subscriptions) = repeat('q', 87), 'registrare di nuovo lo stesso dispositivo aggiorna l''iscrizione');
select pg_temp.fails(format('select save_push_subscription(%L, %L, %L)', 'http://insicuro.example.com/x', repeat('p', 87), repeat('a', 22)), 'un indirizzo non https');
select pg_temp.fails(format('select save_push_subscription(%L, %L, %L)', 'https://push.example.com/x', 'corta', repeat('a', 22)), 'una chiave troppo corta');
select pg_temp.fails(format('insert into push_subscriptions (user_id, endpoint, p256dh, auth) values (%L, %L, %L, %L)', '00000000-0000-0000-0000-00000000000d', 'https://x.example.com/1', repeat('p', 87), repeat('a', 22)), 'scrivere l''iscrizione senza la funzione');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok((select count(*) from push_subscriptions) = 0, 'un altro utente non vede le iscrizioni altrui');
select pg_temp.fails('select claim_push_notifications()', 'un utente prende gli avvisi da inviare');
delete from push_subscriptions;
reset role;
select pg_temp.ok((select count(*) from push_subscriptions) = 1, 'un altro utente non cancella le iscrizioni altrui');
-- Il servizio prende gli avvisi non ancora inviati, una volta sola.
select pg_temp.as_service();
select count(*) as n1 from claim_push_notifications(1440) \gset
select count(*) as n2 from claim_push_notifications(1440) \gset
select pg_temp.ok(:n1 > 0 and :n2 = 0, 'ogni avviso va al telefono una sola volta');
reset role;
-- Un dispositivo condiviso passa all'utente che lo registra per ultimo.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select save_push_subscription('https://push.example.com/send/abc', repeat('p', 87), repeat('a', 22), 'iPhone');
reset role;
select pg_temp.ok((select user_id from push_subscriptions where endpoint = 'https://push.example.com/send/abc') = '00000000-0000-0000-0000-00000000000b', 'un telefono condiviso passa all''ultimo utente');

-- ---------- Cancellare una richiesta (solo amministratore) ----------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select request_leave((select v from ids where k = 'A'), '2027-05-03', '2027-05-07', 'ferie', 'prova') as lv3 \gset
select pg_temp.fails(format('select delete_leave(%L)', :'lv3'), 'la dipendente cancella una richiesta');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.fails(format('select delete_leave(%L)', :'lv3'), 'il pianificatore cancella una richiesta');
select decide_leave(:'lv3', true, '') as dec3 \gset
select pg_temp.ok((select count(*) from employees where id = :'emp_id' and absences @> '[{"from": "2027-05-03", "to": "2027-05-07"}]') = 1, 'approvata: l''assenza c''è');
select pg_temp.ok((select absences from employees where id = :'emp_id') @> format('[{"requestId": "%s"}]', :'lv3')::jsonb, 'l''assenza ricorda la richiesta da cui viene');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.fails(format('select delete_leave(%L)', :'lv3'), 'un''altra azienda cancella la richiesta');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select delete_leave(:'lv3') as del3 \gset
select pg_temp.ok((select count(*) from leave_requests where id = :'lv3') = 0, 'l''amministratore cancella la richiesta approvata');
select pg_temp.ok((select count(*) from employees where id = :'emp_id' and absences @> '[{"from": "2027-05-03", "to": "2027-05-07"}]') = 0, 'e con lei sparisce l''assenza');
select pg_temp.ok((select count(*) from employees where id = :'emp_id' and absences @> '[{"from": "2027-02-01", "to": "2027-02-05"}]') = 1, 'le altre assenze restano');
select pg_temp.ok((select count(*) from notifications where ref ->> 'requestId' = :'lv3') = 0, 'spariscono anche gli avvisi collegati');
select pg_temp.ok((select count(*) from audit where action like 'Richiesta di % cancellata con la sua assenza') = 1, 'la cancellazione resta nel registro');
select pg_temp.fails(format('select delete_leave(%L)', :'lv3'), 'cancellare una richiesta che non c''è più');
reset role;
-- Una richiesta in attesa si cancella senza toccare nessuna assenza.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select request_leave((select v from ids where k = 'A'), '2027-06-01', '2027-06-02', 'permesso', '') as lv4 \gset
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select delete_leave(:'lv4');
select pg_temp.ok((select count(*) from leave_requests where id = :'lv4') = 0, 'cancellata anche una richiesta in attesa');
reset role;

-- ---------- Mesi negli avvisi ----------
select pg_temp.ok(month_list_text('["2027-01"]') = 'di gennaio' and month_list_text('["2026-12","2027-01"]') = 'di dicembre e gennaio'
  and month_list_text('["2026-12","2027-01","2027-02"]') = 'di dicembre, gennaio e febbraio' and month_list_text('[]') = 'del periodo', 'i mesi si scrivono in italiano');
select pg_temp.ok((publication_text('{"updated": true, "added": 2, "removed": 1, "total": 17, "months": ["2026-12"]}'))[1] = 'Il tuo orario di dicembre è cambiato', 'titolo della ripubblicazione con il mese');
select pg_temp.ok(merge_pub_ref('{"months": ["2026-12"], "total": 1}', '{"months": ["2027-01","2026-12"], "total": 2}') -> 'months' = '["2026-12","2027-01"]', 'unendo due settimane i mesi non si ripetono');

-- ---------- Ore del mese: proroghe per persona e monte ore per negozio ----------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
update employees set month_hours = '{"2027-02": 1800}' where code = 'E1' and company_id = (select v from ids where k = 'A');
select pg_temp.ok((select month_hours ->> '2027-02' from employees where code = 'E1' and company_id = (select v from ids where k = 'A')) = '1800', 'il pianificatore scrive le ore del mese di una persona');
update stores set month_budgets = '{"2027-02": 28800}' where code = 'CEN' and company_id = (select v from ids where k = 'A');
select pg_temp.ok((select month_budgets ->> '2027-02' from stores where code = 'CEN' and company_id = (select v from ids where k = 'A')) = '28800', 'il pianificatore scrive il monte ore di un negozio');
select pg_temp.fails('update employees set month_hours = ''[1]'' where code = ''E1''', 'ore del mese che non sono un oggetto');
select pg_temp.fails('update stores set month_budgets = ''5'' where code = ''CEN''', 'monte ore che non è un oggetto');
select pg_temp.fails('update stores set name = ''X'' where code = ''CEN''', 'il pianificatore rinomina il negozio');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
update employees set month_hours = '{"2027-02": 3600}';
reset role;
select pg_temp.ok((select month_hours ->> '2027-02' from employees where code = 'E1' and company_id = (select v from ids where k = 'A')) = '1800', 'la dipendente non cambia le ore del mese');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.ok((select count(*) from employees where month_hours <> '{}') = 0, 'un''altra azienda non vede le ore del mese');
reset role;

-- ---------- Registro delle ore: saldo, correzioni, chiusura del mese ----------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select add_ledger_entry((select v from ids where k = 'A'), :'emp_id', '2027-02', 'saldo-iniziale', 720, 'partenza');
select pg_temp.ok((select sum(minutes) from hour_ledger) = 720, 'il pianificatore scrive il saldo iniziale');
select pg_temp.fails('select add_ledger_entry((select v from ids where k = ''A''), ''' || :'emp_id' || ''', ''2027-02'', ''rettifica'', 60, '''')', 'rettifica senza motivo');
select pg_temp.fails('select add_ledger_entry((select v from ids where k = ''A''), ''' || :'emp_id' || ''', ''2027-02'', ''extra'', 60, ''x'')', 'un extra non si scrive a mano');
select pg_temp.fails('insert into hour_ledger (company_id, employee_id, month, kind, source, minutes) select company_id, id, ''2027-02'', ''extra'', ''manuale'', 60 from employees limit 1', 'nessuna scrittura diretta sul registro');
select set_month_adjustment((select v from ids where k = 'A'), :'emp_id', '2027-02', 120, '2 ore di chiusura in ritardo');
select pg_temp.ok((select minutes from month_adjustments) = 120, 'correzione delle ore fatte');
select pg_temp.fails('select set_month_adjustment((select v from ids where k = ''A''), ''' || :'emp_id' || ''', ''2027-02'', 60, '''')', 'correzione senza motivo');
select close_month((select v from ids where k = 'A'), '2027-02', json_build_array(json_build_object('employee_id', :'emp_id', 'extra', 360, 'recupero', 120))::jsonb);
select pg_temp.ok((select sum(minutes) from hour_ledger where employee_id = :'emp_id') = 720 + 360 - 120, 'la chiusura registra extra e recuperi nel saldo');
select pg_temp.ok((select count(*) from month_closures) = 1, 'mese chiuso');
select pg_temp.fails('select close_month((select v from ids where k = ''A''), ''2027-02'', ''[]''::jsonb)', 'il mese è già chiuso');
select pg_temp.fails('select set_month_adjustment((select v from ids where k = ''A''), ''' || :'emp_id' || ''', ''2027-02'', 30, ''x'')', 'a mese chiuso non si corregge');
select pg_temp.fails('select reopen_month((select v from ids where k = ''A''), ''2027-02'')', 'il pianificatore non riapre il mese');
select pg_temp.fails('select delete_ledger_entry((select id from hour_ledger where source = ''manuale'' limit 1))', 'il pianificatore non toglie un movimento');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.ok((select count(*) from hour_ledger) + (select count(*) from month_adjustments) + (select count(*) from month_closures) = 0, 'la dipendente non vede il registro delle ore');
select pg_temp.fails('select add_ledger_entry((select v from ids where k = ''A''), ''' || :'emp_id' || ''', ''2027-02'', ''saldo-iniziale'', 60, '''')', 'la dipendente non scrive nel registro');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.ok((select count(*) from hour_ledger) = 0, 'un''altra azienda non vede il registro');
select pg_temp.fails('select close_month((select v from ids where k = ''A''), ''2027-03'', ''[]''::jsonb)', 'un''altra azienda non chiude il mese');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select reopen_month((select v from ids where k = 'A'), '2027-02');
select pg_temp.ok((select sum(minutes) from hour_ledger where employee_id = :'emp_id') = 720 and (select count(*) from month_closures) = 0, 'riaprendo il mese i movimenti automatici spariscono, il saldo iniziale resta');
select delete_ledger_entry((select id from hour_ledger where source = 'manuale' limit 1));
select pg_temp.ok((select count(*) from hour_ledger) = 0, 'l''amministratore toglie un movimento manuale');
select pg_temp.ok((select count(*) from audit where action like 'Mese 2027-02 %') = 2, 'chiusura e riapertura nel registro delle modifiche');
reset role;

\echo 'Tutti i test del database sono passati.'
