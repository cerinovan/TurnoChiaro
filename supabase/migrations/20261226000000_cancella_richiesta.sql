-- Un amministratore può cancellare del tutto una richiesta di ferie o permessi (in qualunque stato), per esempio dopo una prova.
-- Se era approvata, toglie anche l'assenza che aveva creato nella scheda della persona, e gli avvisi collegati.
-- Da ora l'assenza creata da una richiesta ricorda da quale richiesta viene (requestId); per le richieste già approvate prima,
-- l'assenza si riconosce da date e tipo uguali.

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

create function delete_leave(p_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare r leave_requests; removed jsonb := '[]'; ename text; who text;
begin
  select * into r from leave_requests where id = p_id for update;
  if r.id is null or not is_admin(r.company_id) then raise exception 'Richiesta non trovata' using errcode = 'P0002'; end if;
  if r.status = 'approvata' then
    select coalesce(jsonb_agg(a ->> 'id'), '[]') into removed from employees e, jsonb_array_elements(e.absences) a
      where e.id = r.employee_id and e.company_id = r.company_id
        and (a ->> 'requestId' = r.id::text
          or (a ->> 'requestId' is null and a ->> 'from' = r.from_date::text and a ->> 'to' = r.to_date::text and a ->> 'kind' = r.kind));
    update employees e set absences = coalesce((select jsonb_agg(a) from jsonb_array_elements(e.absences) a where not (removed ? (a ->> 'id'))), '[]'::jsonb)
      where e.id = r.employee_id and e.company_id = r.company_id;
  end if;
  delete from notifications where company_id = r.company_id and ref ->> 'requestId' = r.id::text;
  delete from leave_requests where id = p_id;
  select first_name || case when last_name = '' then '' else ' ' || last_name end into ename from employees where id = r.employee_id;
  who := coalesce((select email from auth.users where id = auth.uid()), '');
  insert into audit (company_id, user_id, actor, action) values (r.company_id, auth.uid(), who,
    format('Richiesta di %s (%s – %s) cancellata%s', ename, to_char(r.from_date, 'DD/MM'), to_char(r.to_date, 'DD/MM'),
      case when jsonb_array_length(removed) > 0 then ' con la sua assenza' else '' end));
  return jsonb_build_object('removedAbsences', removed);
end $$;
revoke execute on function delete_leave from public, anon;
grant execute on function delete_leave to authenticated;
