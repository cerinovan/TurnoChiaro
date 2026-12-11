-- Svuotare tutto il calendario (bozze, versioni pubblicate, ore accettate) anche nell'azienda vera:
-- solo un amministratore. L'eliminazione dell'azienda resta possibile solo per le aziende di prova.
create function clear_calendar(p_company uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin(p_company) then raise exception 'Solo un amministratore può svuotare il calendario' using errcode = '42501'; end if;
  perform set_config('turnochiaro.wipe', 'on', true);
  delete from shifts where company_id = p_company;
  delete from schedules where company_id = p_company;
  delete from authorizations where company_id = p_company;
  perform set_config('turnochiaro.wipe', 'off', true);
  insert into audit (company_id, user_id, actor, action)
    values (p_company, auth.uid(), coalesce((select email from auth.users where id = auth.uid()), ''), 'Calendario svuotato: tutti i turni, anche pubblicati');
end $$;
revoke execute on function clear_calendar from public, anon;
grant execute on function clear_calendar to authenticated;
