-- Preferenze nella disponibilità: per giorno della settimana e parte del giorno, «volentieri» o «meglio di no».
-- { "0": { "M": "si", "P": "no" }, ... } (0 = lunedì, M = mattina, P = pomeriggio). Sono un criterio morbido del generatore.
-- Le scrivono amministratore e pianificatore; i dipendenti non le vedono.
alter table employees add column preferences jsonb not null default '{}' check (jsonb_typeof(preferences) = 'object');

create or replace function guard_employee() returns trigger language plpgsql as $$
begin
  if not is_service() and not is_admin(new.company_id) then
    if (to_jsonb(new) - 'weeks' - 'availability' - 'absences' - 'preferences' - 'updated_at') is distinct from (to_jsonb(old) - 'weeks' - 'availability' - 'absences' - 'preferences' - 'updated_at') then
      raise exception 'Solo un amministratore può modificare profilo, limiti e anagrafica' using errcode = '42501';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
