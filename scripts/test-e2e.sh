#!/usr/bin/env bash
# Prove dell'interfaccia nel browser: costruisce dist/ (modalità dimostrativa) e lancia i test Playwright.
set -euo pipefail
cd "$(dirname "$0")/.."
SUPABASE_ANON_KEY= node scripts/build.mjs >/dev/null
node --test --test-concurrency=2 test/e2e/*.test.js
