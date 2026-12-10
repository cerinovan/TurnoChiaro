-- Nuovo ruolo «dipendente»: consulta solo i turni pubblicati della propria azienda.
-- (Il valore va aggiunto in una migrazione separata: PostgreSQL non lo rende usabile nella stessa transazione.)
alter type member_role add value if not exists 'dipendente';
