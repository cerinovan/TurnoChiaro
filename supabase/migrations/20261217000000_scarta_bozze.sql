-- Scarta tutte le bozze dell'azienda (pianificatore e amministratore): le versioni pubblicate restano.
create function discard_drafts(p_company uuid) returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not has_role(p_company) then raise exception 'Solo amministratori e pianificatori possono scartare le bozze' using errcode = '42501'; end if;
  delete from shifts where company_id = p_company and schedule_id in (select id from schedules where company_id = p_company and status = 'bozza');
  delete from schedules where company_id = p_company and status = 'bozza';
  get diagnostics n = row_count;
  insert into audit (company_id, user_id, actor, action)
    values (p_company, auth.uid(), coalesce((select email from auth.users where id = auth.uid()), ''), format('Scartate tutte le bozze (%s)', n));
  return n;
end $$;
revoke execute on function discard_drafts from public, anon;
grant execute on function discard_drafts to authenticated;
