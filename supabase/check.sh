#!/usr/bin/env bash
# Why do alerts not arrive?   npm run check -- <project-ref>
# Prints counts and states only, so the result may be shown to others.
set -euo pipefail
cd "$(dirname "$0")/.."
REF="${1:-}"
[ -n "$REF" ] || REF="$(cat supabase/.temp/project-ref 2>/dev/null || true)"
[[ "$REF" =~ ^[a-z]{20}$ ]] || { echo "Project ref chahiye. Misaal: npm run check -- abcdefghijklmnopqrst"; exit 1; }
npx --yes supabase@3.8.0 db query --remote="$REF" --read-only --file supabase/check.sql
