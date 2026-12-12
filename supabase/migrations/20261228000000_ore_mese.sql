-- Ore del mese. Due dati nuovi, che scrivono amministratore e pianificatore:
--  * employees.month_hours: ore a settimana di una persona in un dato mese (la «proroga»), { "2026-12": 1800 } in minuti.
--    Se manca, vale il contratto base (ore abituali della persona).
--  * stores.month_budgets: monte ore del negozio per mese, { "2026-12": 28800 } in minuti, dato dall'azienda.
alter table employees add column month_hours jsonb not null default '{}' check (jsonb_typeof(month_hours) = 'object');
alter table stores add column month_budgets jsonb not null default '{}' check (jsonb_typeof(month_budgets) = 'object');

create or replace function guard_employee() returns trigger language plpgsql as $$
begin
  if not is_service() and not is_admin(new.company_id) then
    if (to_jsonb(new) - 'weeks' - 'availability' - 'absences' - 'preferences' - 'month_hours' - 'updated_at') is distinct from (to_jsonb(old) - 'weeks' - 'availability' - 'absences' - 'preferences' - 'month_hours' - 'updated_at') then
      raise exception 'Solo un amministratore può modificare profilo, limiti e anagrafica' using errcode = '42501';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

create or replace function guard_store() returns trigger language plpgsql as $$
begin
  if not is_service() and not is_admin(new.company_id) then
    if (to_jsonb(new) - 'overlap_days' - 'month_budgets' - 'updated_at') is distinct from (to_jsonb(old) - 'overlap_days' - 'month_budgets' - 'updated_at') then
      raise exception 'Solo un amministratore può modificare il negozio, salvo i giorni di compresenza e il monte ore' using errcode = '42501';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
