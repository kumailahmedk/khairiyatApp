#!/usr/bin/env bash
# Sets up a Supabase project for Khairiyat. Safe to run again.
#   npm run supabase:setup -- <project-ref>
# The project ref is the 20 letters in the dashboard address: supabase.com/dashboard/project/<ref>
set -euo pipefail
cd "$(dirname "$0")/.."
REF="${1:-}"
[[ "$REF" =~ ^[a-z]{20}$ ]] || { echo "Project ref chahiye (20 chhote huroof). Misaal: npm run supabase:setup -- abcdefghijklmnopqrst"; exit 1; }
sb() { npx --yes supabase@3.8.0 "$@"; }

echo "1/6 Login";  sb projects list >/dev/null 2>&1 || sb login
echo "2/6 Project se jorna"; sb link --project-ref "$REF"

# A new secret each time, given to the database and the function together. Never printed or saved.
umask 077
TMP="$(mktemp)"; trap 'rm -f "$TMP"' EXIT
export PUSH_URL="https://$REF.supabase.co/functions/v1/push"
PUSH_SECRET="$(openssl rand -hex 32)"; export PUSH_SECRET
echo "PUSH_SECRET=$PUSH_SECRET" > "$TMP"

echo "3/6 Settings (tabdeeli dekh kar y dabayein)"; sb config push --remote="$REF"
echo "4/6 Database"
# Files already run by hand are only marked as done, never run twice.
FOUND="$(sb db query --remote="$REF" --read-only --file supabase/already_run.sql 2>&1)" || { echo "$FOUND"; exit 1; }
RAN="$(printf '%s' "$FOUND" | grep -oE 'RAN:[0-9 ]*:END' | head -1 | sed -E 's/^RAN://; s/:END$//')" || { echo "$FOUND"; echo "Database ki halat samajh nahi aayi."; exit 1; }
case "$RAN" in *999*) echo "SQL files pehle adhoori chali hain. Yahan ruk raha hoon, kuch nahi badla. Yeh lines Claude ko dikhayein: RAN=$RAN"; exit 1;; esac
if [ -n "$RAN" ]; then
  echo "Pehle se chal chuki hain: $RAN. Inhein darj kar raha hoon."
  # shellcheck disable=SC2086
  sb migration repair --remote="$REF" --status applied $RAN
fi
sb db push --remote="$REF" --include-all
echo "5/6 Push function"
sb secrets set --env-file "$TMP" --remote="$REF"
sb functions deploy push --use-api --no-verify-jwt --remote="$REF"

# "db push" does not always change a secret that exists already. Then the database and the function had different
# ones, and every alert was refused without a word. So it is written here each time.
SECRET_SQL="$(mktemp)"; trap 'rm -f "$TMP" "$SECRET_SQL"' EXIT
cat > "$SECRET_SQL" <<SQL
do \$\$ declare found_id uuid; begin
  select id into found_id from vault.secrets where name = 'push_url';
  if found_id is null then perform vault.create_secret('$PUSH_URL', 'push_url'); else perform vault.update_secret(found_id, '$PUSH_URL'); end if;
  select id into found_id from vault.secrets where name = 'push_secret';
  if found_id is null then perform vault.create_secret('$PUSH_SECRET', 'push_secret'); else perform vault.update_secret(found_id, '$PUSH_SECRET'); end if;
end \$\$;
SQL
sb db query --remote="$REF" --file "$SECRET_SQL"

echo "6/6 App ki .env file"
if [ -f .env ]; then echo ".env pehle se hai, usay nahi chhera."
else
  # Only a public key may go into the app: publishable, or the older anon key.
  KEY="$(sb projects api-keys --remote="$REF" --output json 2>/dev/null | node -e '
    let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s),l=Array.isArray(j)?j:j.keys||j.api_keys||[];
    const v=k=>String(k.api_key||k.key||""),k=l.find(k=>v(k).startsWith("sb_publishable_"))||l.find(k=>k.name==="anon");process.stdout.write(k?v(k):"")}catch{}})' || true)"
  if [ -n "$KEY" ]; then printf 'EXPO_PUBLIC_SUPABASE_URL=https://%s.supabase.co\nEXPO_PUBLIC_SUPABASE_KEY=%s\n' "$REF" "$KEY" > .env; echo ".env ban gayi."
  else echo "Key nahi mili. .env.example ko .env naam se copy karein aur dashboard > API Keys se publishable key daalein."; fi
fi
echo; echo "Check: neeche teen jobs nazar aani chahiyein"
sb db query --remote="$REF" --read-only "select jobname, active from cron.job where jobname like 'khairiyat%'"

echo; echo "Check: kya database push function tak pohanchta hai?"
sb db query --remote="$REF" "select public.kick_push()" >/dev/null
sleep 12
ANSWER="$(sb db query --remote="$REF" --read-only "select 'ANSWER:' || coalesce((select coalesce(status_code::text, 'timeout') from net._http_response order by id desc limit 1), 'none') || ':END' as answer" 2>&1 | grep -oE 'ANSWER:[a-z0-9]+:END' | head -1 || true)"
if [ "$ANSWER" = "ANSWER:200:END" ]; then echo "Alerts ka raasta: THEEK (200)"
else echo "Alerts ka raasta: MASLA ($ANSWER). Yeh line aur 'npm run check' ka jawab Claude ko dikhayein."; fi
echo "Supabase tayyar hai."
