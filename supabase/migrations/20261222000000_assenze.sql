-- Assenze con intervallo di date (ferie, permessi, malattia, recupero ore): per ogni persona, un elenco
-- [{ id, from, to, kind, note }]. Le inseriscono e le tolgono sia l'amministratore sia il pianificatore.
-- I dipendenti non le vedono (nemmeno la malattia): published_roster non le contiene.
alter table employees add column absences jsonb not null default '[]' check (jsonb_typeof(absences) = 'array');

create or replace function guard_employee() returns trigger language plpgsql as $$
begin
  if not is_service() and not is_admin(new.company_id) then
    if (to_jsonb(new) - 'weeks' - 'availability' - 'absences' - 'updated_at') is distinct from (to_jsonb(old) - 'weeks' - 'availability' - 'absences' - 'updated_at') then
      raise exception 'Solo un amministratore può modificare profilo, limiti e anagrafica' using errcode = '42501';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
