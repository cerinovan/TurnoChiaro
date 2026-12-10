#!/usr/bin/env bash
# Copia motore e adattatore nel servizio di pubblicazione, così server e app validano con lo stesso codice.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p supabase/functions/_shared
cp app/engine.js app/adapter.js supabase/functions/_shared/
echo "supabase/functions/_shared aggiornata"
