# Mettere online Turnochiaro

Servono due account gratuiti: **Supabase** (database, accessi, servizio di pubblicazione) e **Cloudflare** (pubblica l'app).
Tempo stimato: 20–30 minuti, una volta sola. Dopo, ogni modifica caricata su GitHub va online da sola.

## 1. Supabase: il database
1. Vai su https://supabase.com, accedi con GitHub e crea un progetto (**New project**).
   - Nome: `turnochiaro`. Regione: **Central EU (Frankfurt)** o un'altra in Europa.
   - Scegli una **password del database** e conservala: serve al passo 3.
2. Quando il progetto è pronto, apri **Project Settings → API** e annota:
   - **Project URL** (es. `https://abcdefgh.supabase.co`);
   - la chiave **anon / publishable** (è pubblica per progetto: la sicurezza è data dalle regole del database).
   - L'identificativo del progetto è la parte `abcdefgh` dell'indirizzo.
3. Crea un **token di accesso** su https://supabase.com/dashboard/account/tokens (nome: `github-turnochiaro`).

## 2. GitHub: aggiornamento automatico del database
Nel repository, **Settings → Secrets and variables → Actions**:
- scheda *Secrets* → **New repository secret**:
  - `SUPABASE_ACCESS_TOKEN` = il token del passo 1.3;
  - `SUPABASE_DB_PASSWORD` = la password del database;
- l'identificativo del progetto (`ededkogcwcqrjgxhchwk`) è già scritto nella configurazione: non serve altro.

Poi **Actions → Aggiorna database e servizio di pubblicazione → Run workflow**. In un paio di minuti crea le tabelle,
le regole di sicurezza e il servizio di pubblicazione. Da quel momento parte da solo a ogni modifica del database.

## 3. Cloudflare: l'app
1. Vai su https://dash.cloudflare.com, crea un account e apri **Workers & Pages → Create** → **Import a repository**.
2. Collega GitHub e scegli il repository `TurnoChiaro`.
3. Impostazioni:
   - Project name: `turnochiaro`
   - Build command: `node scripts/build.mjs`
   - Deploy command: `npx wrangler deploy` (usa `wrangler.jsonc`, che pubblica la cartella `dist/`)
   - **Advanced settings → Build variables**: `SUPABASE_ANON_KEY` = chiave anon/publishable
     (l'indirizzo `https://ededkogcwcqrjgxhchwk.supabase.co` è già impostato; `SUPABASE_URL` serve solo per un altro progetto).
4. **Deploy**. Otterrai un indirizzo tipo `https://turnochiaro.<tuo-nome>.workers.dev`.

(Funzionano anche Cloudflare Pages o Netlify: build `node scripts/build.mjs`, cartella `dist`, stessa variabile.)

## 4. Supabase: indirizzo dell'app per le email
In Supabase, **Authentication → URL Configuration**:
- **Site URL**: l'indirizzo di Cloudflare (es. `https://turnochiaro.pages.dev`);
- **Redirect URLs**: aggiungi lo stesso indirizzo.

Così i link nelle email di conferma e di recupero password riportano all'app.

> Il servizio email incluso in Supabase invia poche email all'ora ed è pensato per le prove. Per molti utenti
> conviene collegare un servizio email (Authentication → Emails → SMTP), oppure disattivare la conferma email
> (Authentication → Sign In / Providers → Email → *Confirm email*) finché gli utenti sono persone di fiducia.

## 5. Installare l'app su iPhone
1. Apri l'indirizzo dell'app in **Safari**.
2. Tocca **Condividi** → **Aggiungi alla schermata Home** → **Aggiungi**.
3. Apri Turnochiaro dalla schermata Home, crea l'account e poi l'azienda.

Su Android: Chrome → menu → **Installa app**. Dal computer funziona in qualsiasi browser.

## Invitare altre persone
La persona crea il suo account dall'app; poi un amministratore la aggiunge in **Impostazioni azienda → Utenti**
indicando la sua email e il ruolo (pianificatore o amministratore).

## Costi e limiti del piano gratuito
- Supabase gratuito: il progetto **va in pausa dopo una settimana senza utilizzo**; si riattiva dal pannello Supabase
  (Restore project). Il piano Pro (circa 25 $/mese) non va in pausa e include backup giornalieri.
- Cloudflare Pages gratuito: sufficiente per questo uso.
