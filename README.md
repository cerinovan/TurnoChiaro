# Turnochiaro — prototipo client-side (§17)

Prototipo senza backend che valida layout, flussi e motore di generazione descritti in `piano-sviluppo-turnochiaro.md`.
**Dati demo di sessione, nessuna persistenza, nessuna autenticazione reale; i flag di ruolo non sono sicurezza; algoritmo dimostrativo; non è una fonte ufficiale di pubblicazione.**

## File
- `engine.js` — motore isolato (UMD, nessuna dipendenza): tempo, ereditarietà dei parametri, componibilità dei target, generazione, validazione, diagnostica. Non contiene orari: riceve tutto già risolto da `resolveInput`.
- `demo.js` — due aziende demo con impostazioni diverse (Bottega Aurora: 09–15 / 15–21 / 13–19, due negozi; Ottica Levante: 08–14 / 14–20 / 11–17, domenica chiusa). I valori predefiniti di §0 stanno in `defaultSettings()` / `defaultTemplates()`, usati solo alla creazione.
- `index.html` — interfaccia in italiano: Pianificazione, Persone, Negozi, Impostazioni azienda, Storico.
- `test/engine.test.js` — 18 test unitari: `node --test test/engine.test.js`.

## Algoritmo
Euristica spiegabile: ricerca con backtracking limitato (40 000 nodi) e MRV (prima la copertura con meno candidati), candidati ordinati per ore mancanti al target, poi negozio base (solo preferenza morbida). A ogni foglia gli extra vengono cercati per persona con una DFS che compone esattamente le ore mancanti; se non basta si prosegue la ricerca e si tiene la soluzione migliore (meno coperture scoperte, poi meno ore mancanti). L'interfaccia non dichiara mai il piano «ottimo».

## Assunzioni (modificabili)
1. Settimana da lunedì (`weekStartDay` configurabile); giorni 0 = lunedì … 6 = domenica.
2. Ereditarietà: orario `eccezione per data > negozio > azienda`; target `settimana > persona > azienda (primo target ammesso)`; disponibilità `settimana > ricorrente > tutto il giorno`.
3. Una fascia standard che esce dall'orario di apertura non è richiesta e produce un **avviso**; una compresenza configurata ma fuori orario produce un **bloccante**.
4. Disponibilità parziale valida solo se copre l'intera fascia.
5. Fasce personalizzate (`custom`) utilizzabili da una persona solo se incluse nel suo profilo o in un'eccezione autorizzata; il generatore le usa solo come extra.
6. Target non raggiunto esattamente = bloccante (§7.1). Target non componibile con le durate della persona = bloccante con suggerimento.
7. Eccezione 39 ore: solo amministratore, motivazione obbligatoria, valida per una persona e una settimana, richiede una fascia personalizzata abilitata (demo: «Parziale mattina» 09:00–12:00). Senza autorizzazione 39 ore non è selezionabile.
8. Una persona appartiene a una sola azienda; le sovrapposizioni tra aziende non sono controllate (§7.6).
9. Modificare un piano pubblicato apre una nuova bozza (versione +1); alla pubblicazione la precedente diventa «sostituito». Lo snapshot della configurazione è salvato con la versione.
10. Utente demo: amministratore in Bottega Aurora, pianificatore in Ottica Levante (AC-17). Il pianificatore può gestire le compresenze ma non orari, fasce, target ammessi o limiti.

## Copertura dei criteri di accettazione
| AC | Dove |
|---|---|
| 01, 04, 06 | test «generazione»; tabellone |
| 02 | test «compresenza solo nei giorni configurati»; Negozi |
| 03 | test «negozio diverso dal base» |
| 05 | test «ereditarietà target» |
| 07 | test «limiti»; Persone |
| 08 | test «nessun riposo implicito» |
| 09 | test «39 ore»; Persone → Richiedi 39 ore |
| 10, 17 | UI disabilitata per il pianificatore (il backend reale dovrà verificarlo) |
| 11 | test «copertura impossibile» |
| 12 | pulsante Pubblica disabilitato con bloccanti; Storico |
| 13 | eccezione per data Stazione 17/12; snapshot nelle versioni |
| 14 | test «motore senza costanti di orario» |
| 15 | Persone: fasce e target per persona, etichette ereditato/sovrascritto |
| 16 | test «isolamento»; selettore azienda |

## Fuori dal prototipo (da fare nella Fase 1)
Backend con autorizzazione lato server, PostgreSQL con `companyId` e Row-Level Security, API `/companies/{id}/…`, audit persistente, controllo di concorrenza, test di integrazione ed E2E.
