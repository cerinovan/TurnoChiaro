-- Le eccezioni della settimana (ore diverse dal solito, con eventuale turno di durata diversa) si possono revocare:
-- solo un amministratore, e l'unica modifica ammessa è da «approvata» a «revocata». Nient'altro di una riga cambia.
grant update (status) on authorizations to authenticated;

create function guard_authorization_update() returns trigger language plpgsql as $$
begin
  if old.status = 'approvata' and new.status = 'revocata' and (to_jsonb(new) - 'status') = (to_jsonb(old) - 'status') then
    return new;
  end if;
  raise exception 'Un''eccezione si può solo revocare' using errcode = '42501';
end $$;
create trigger guard_authorization_update before update on authorizations for each row execute function guard_authorization_update();

create policy upd on authorizations for update using (is_admin(company_id)) with check (is_admin(company_id));
