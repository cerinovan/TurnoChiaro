# Turnochiaro

Web app installabile (PWA) per creare, verificare e pubblicare i turni settimanali di uno o più negozi,
per una o più aziende, secondo la specifica «Turnochiaro — Specifica per lo sviluppo della web app».

- **Senza configurazione** l'app parte in **modalità dimostrativa**: due aziende di esempio, nessun salvataggio.
- **Con Supabase** diventa un'app vera: account, aziende separate, ruoli, salvataggio e pubblicazione controllata dal server.
  Come attivarla: [docs/ATTIVAZIONE.md](docs/ATTIVAZIONE.md).

## Struttura
| Percorso | Contenuto |
|---|---|
| `app/index.html` | Interfaccia (italiano): Pianificazione, Persone, Negozi, Impostazioni azienda, Storico; accesso e creazione azienda |
| `app/engine.js` | Motore isolato: ereditarietà dei parametri, componibilità dei target, generazione, validazione, diagnostica. Nessun orario nel codice |
| `app/adapter.js` | Conversione righe del database ↔ forma del motore; usato dall'app e dal servizio di pubblicazione |
| `app/data.js` | Accesso, caricamento e salvataggio su Supabase (solo ciò che cambia) |
| `app/demo.js` | Dati dimostrativi e valori predefiniti proposti alla creazione di un'azienda |
| `app/sw.js`, `app/manifest.webmanifest`, `app/icons/` | Installazione su iPhone/Android e apertura offline |
| `supabase/migrations/` | Schema PostgreSQL, Row-Level Security, regole sui dati, funzioni |
| `supabase/functions/publish/` | Servizio di pubblicazione: rivalida con il motore e pubblica solo senza conflitti rigidi |
| `scripts/` | `build.mjs` (prepara `dist/`), `test-db.sh`, `prepare-functions.sh` |
| `test/` | Test del motore e dell'adattatore (Node) e del database (SQL) |

## Comandi
```bash
npm test             # motore e adattatore (20 test)
npm run test:db      # permessi e isolamento sul database, con un PostgreSQL temporaneo (32 controlli)
npm run build        # crea dist/ ; con SUPABASE_URL e SUPABASE_ANON_KEY collega l'app al database
```
GitHub Actions esegue i test a ogni push (`.github/workflows/ci.yml`) e, su `main`, aggiorna database e servizio
di pubblicazione se i segreti Supabase sono configurati (`deploy-supabase.yml`).

## Sicurezza: cosa garantisce il server
L'interfaccia nasconde le azioni non permesse, ma le regole valgono nel database anche se l'interfaccia viene aggirata:
- **Isolamento tra aziende**: ogni tabella ha `company_id`; le regole RLS mostrano solo le aziende di cui si è membri
  (un identificativo di un'altra azienda non restituisce nulla, come un 404). Le chiavi esterne composte impediscono
  turni con persone, negozi o fasce di un'altra azienda.
- **Ruoli per azienda**: l'amministratore gestisce negozi, persone, fasce, target ammessi, limiti, utenti ed eccezioni;
  il pianificatore gestisce turni, compresenze, target settimanali e disponibilità.
- **Dipendenti**: un account con ruolo `dipendente` è collegato a una persona e non legge nessuna tabella. Vede solo i turni
  pubblicati tramite `published_roster`, che espone delle persone solo il nome (niente ore obiettivo, disponibilità, limiti o note).
  L'anteprima «Vedi come…» dell'amministratore usa la stessa funzione, quindi mostra esattamente ciò che il dipendente vedrebbe.
- **Pubblicazione**: solo tramite il servizio `publish`, che ricarica i dati, li valida con lo stesso motore e
  pubblica solo se non ci sono conflitti rigidi. Le versioni pubblicate e i loro turni sono immutabili; una nuova
  pubblicazione segna la precedente come «sostituita» e salva una copia della configurazione usata.
- **Eccezione della settimana** (ore diverse dal solito, con eventuale turno di durata diversa): solo amministratore, motivazione obbligatoria, autore registrato dal server, revocabile.
- **Registro attività** con utente e data impostati dal server.

## Algoritmo
Euristica spiegabile: ricerca con backtracking limitato (40 000 nodi) e MRV, candidati ordinati per ore mancanti
al target e negozio abituale (preferenza morbida); a ogni foglia gli extra vengono cercati per persona componendo
esattamente le ore mancanti. Il piano non viene mai dichiarato «ottimo».

## Assunzioni (modificabili)
1. Settimana da lunedì (`weekStartDay`); giorni 0 = lunedì … 6 = domenica.
2. Ereditarietà: orario `eccezione per data > negozio > azienda`; target `settimana > persona > azienda`;
   disponibilità `settimana > ricorrente > tutto il giorno`.
3. Fascia standard fuori orario di apertura: non richiesta, **avviso**. Compresenza configurata fuori orario: **bloccante**.
4. Disponibilità parziale valida solo se copre l'intera fascia.
5. Le fasce personalizzate si usano solo se incluse nel profilo della persona o in un'eccezione autorizzata;
   il generatore le usa solo come extra.
6. Target non raggiunto esattamente o non componibile con le durate disponibili: bloccante, con suggerimento.
7. Una persona appartiene a una sola azienda; le sovrapposizioni tra aziende non sono controllate.
8. Un utente si aggiunge a un'azienda solo se ha già un account (invito per email: estensione futura).
9. I dati richiedono la connessione; offline si apre l'app ma non si leggono né salvano turni.

## Prossimi passi possibili
Inviti via email, esportazione PDF/Excel dei turni, consultazione per i dipendenti, notifiche, solver a vincoli.


## Registro delle ore (saldo, recuperi, chiusura del mese)

Migrazione `20261229000000_registro_ore.sql`: tabelle `hour_ledger` (movimenti del saldo in minuti: saldo iniziale e rettifiche a mano, extra e recuperi dalla chiusura), `month_adjustments` (correzione delle ore fatte, con motivo) e `month_closures` (mese chiuso). Si scrive solo con le funzioni `add_ledger_entry`, `delete_ledger_entry`, `set_month_adjustment`, `close_month`, `reopen_month`; la lettura è riservata a amministratori e pianificatori. `request_leave` e le assenze accettano `minutes` (permessi e recuperi di poche ore). Il calcolo è in `E.monthSheet(company, month, ledger)`. L'app si apre sul mese, nella scheda *Passi* (`app/ui/95-passi.js`).


## Importazione di un mese da testo

`app/importer.js` (`TurnoImporter`): `parse` legge il testo (`TURNOCHIARO-IMPORT 1`, `mese:`, `negozio:`, una riga per giorno), `preview` simula su una copia, `apply` scrive sui dati dell'app come una modifica a mano. Sostituisce solo i turni dei giorni scritti nei negozi nominati; ricorda gli abbinamenti dei nomi in `settings.importAliases` e segna il mese importato in `settings.imports` (il pulsante in *Mese → Passi* si spegne). Un esempio completo è in `test/fixtures/dicembre-2026.txt`.
