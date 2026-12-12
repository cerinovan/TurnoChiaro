// Prepara la cartella dist/ da pubblicare (Cloudflare Pages, Netlify o qualsiasi hosting statico).
// Variabili: SUPABASE_URL, SUPABASE_ANON_KEY (se assenti: modalità dimostrativa).
import { cpSync, rmSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
const out = new URL('../dist/', import.meta.url), src = new URL('../app/', import.meta.url);
rmSync(out, { recursive: true, force: true });
cpSync(src, out, { recursive: true });
// L'interfaccia è scritta a moduli (app/ui/NN-nome.js, in ordine) e qui si unisce in un solo app.js, nello stesso ambito di nomi.
const parts = readdirSync(new URL('ui/', src)).filter(f => f.endsWith('.js')).sort();
writeFileSync(new URL('app.js', out), '{\n' + parts.map(f => readFileSync(new URL('ui/' + f, src), 'utf8')).join('') + '}\n');
rmSync(new URL('ui/', out), { recursive: true, force: true });
const cfg = { supabaseUrl: process.env.SUPABASE_URL || (process.env.SUPABASE_ANON_KEY ? 'https://ededkogcwcqrjgxhchwk.supabase.co' : ''), supabaseAnonKey: process.env.SUPABASE_ANON_KEY || '' };
writeFileSync(new URL('config.js', out), `window.TurnoConfig = ${JSON.stringify(cfg)};\n`);
const version = (process.env.CF_PAGES_COMMIT_SHA || process.env.COMMIT_REF || process.env.GITHUB_SHA || String(Date.now())).slice(0, 12);
const sw = new URL('sw.js', out);
writeFileSync(sw, readFileSync(sw, 'utf8').replace('__VERSION__', version));
if (!cfg.supabaseAnonKey) console.warn('ATTENZIONE: SUPABASE_ANON_KEY non impostata come variabile di build: l\'app sarà in modalità dimostrativa.');
console.log(`dist/ pronta (versione ${version}, ${cfg.supabaseUrl ? 'collegata a ' + cfg.supabaseUrl : 'modalità dimostrativa'})`);
