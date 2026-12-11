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
select pg_temp.fails(format('select add_member(%L, %L, %L)', (select v from ids where k = 'A'), 'carol@example.com', 'amministratore'), 'aggiungersi ad A');
reset role;
select pg_temp.ok((select name from stores where code = 'CEN') = 'Centro', 'l''aggiornamento di Carol non ha toccato A');

-- Alice aggiunge Bob come pianificatore.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select add_member((select v from ids where k = 'A'), 'Bob@Example.com', 'pianificatore');
select pg_temp.ok((select count(*) from company_members((select v from ids where k = 'A'))) = 2, 'Bob compare tra i membri');
select pg_temp.fails(format('select add_member(%L, %L, %L)', (select v from ids where k = 'A'), 'nessuno@example.com', 'pianificatore'), 'aggiungere un utente non registrato');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
update stores set overlap_days = '{"1": true}';
select pg_temp.ok((select overlap_days from stores) = '{"1": true}', 'il pianificatore gestisce le compresenze');
select pg_temp.fails('update stores set name = ''Nuovo nome''', 'il pianificatore rinomina un negozio');
update employees set weeks = '{"2026-12-14": {"target": 1440}}';
select pg_temp.ok((select weeks from employees) ? '2026-12-14', 'il pianificatore cambia il target della settimana');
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
select pg_temp.fails(format('select add_member(%L, %L, %L)', (select v from ids where k = 'A'), 'dave@example.com', 'dipendente'), 'dipendente senza persona collegata');
select pg_temp.fails(format('select add_member(%L, %L, %L, %L)', (select v from ids where k = 'A'), 'dave@example.com', 'dipendente', :'empb_id'), 'dipendente collegato a una persona di un''altra azienda');
select add_member((select v from ids where k = 'A'), 'dave@example.com', 'dipendente', :'emp_id');
select pg_temp.fails(format('select add_member(%L, %L, %L, %L)', (select v from ids where k = 'A'), 'bob@example.com', 'dipendente', :'emp_id'), 'due account per la stessa persona');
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
select pg_temp.fails(format('select add_member(%L, %L, %L)', (select v from ids where k = 'A'), 'carol@example.com', 'amministratore'), 'il dipendente aggiunge utenti');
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

\echo 'Tutti i test del database sono passati.'
