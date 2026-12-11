#!/usr/bin/env bash
# Takes tafiki.com live in one go. Run it from the server after `git pull` (see README / the one-line command):
#   1. installs and runs the tests (stops if any fail)
#   2. backs up the database (stops if the backup fails)
#   3. asks you to type WIPE to delete ALL data and start clean (anything else skips the wipe)
#   4. rebuilds the tables, recreates the Super Admin from api/.env
#   5. switches the website, admin console and command centre to the live backend
#   6. restarts the API and checks the site and settings (no secrets are printed)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
API_URL="https://api.tafiki.com"
step() { printf '\n\033[1;32m▶ %s\033[0m\n' "$1"; }

cd "$ROOT/api"
step "1/6 Installing and running the tests"
npm ci --no-audit --no-fund
npm test

step "2/6 Backing up the database"
npm run backup

step "3/6 Data wipe"
echo "This deletes EVERY member, payment, holding, wallet, mart, delivery and remittance."
echo "The backup above is your only way back."
read -r -p "Type WIPE to delete all data, or press Enter to keep it: " answer </dev/tty || answer=""
if [ "$answer" = "WIPE" ]; then
  WIPE_CONFIRM=WIPE node scripts/wipe-data.js
else
  echo "Wipe skipped. Your data is unchanged."
fi

step "4/6 Rebuilding tables and the Super Admin"
npm run migrate
npm run create-admin || { echo "✖ Could not create the Super Admin. Check SUPERADMIN_NAME, SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD in api/.env, then run: npm run create-admin"; exit 1; }

step "5/6 Switching the website to the live backend"
sed -i "s#<meta name=\"tafiki-api\" content=\"[^\"]*\">#<meta name=\"tafiki-api\" content=\"$API_URL\">#" "$ROOT/web/index.html"
grep -q "name=\"tafiki-api\" content=\"$API_URL\"" "$ROOT/web/index.html" && echo "✔ Website, admin console and command centre now use $API_URL"
sed -i "s#<meta name=\"tafiki-api\" content=\"[^\"]*\">#<meta name=\"tafiki-api\" content=\"$API_URL\">#" "$ROOT/web/marketers/index.html"
grep -q "name=\"tafiki-api\" content=\"$API_URL\"" "$ROOT/web/marketers/index.html" && echo "✔ Marketers portal now uses $API_URL"

step "6/6 Restarting the API and checking"
npm prune --omit=dev --no-audit --no-fund >/dev/null
pm2 restart tafiki-api 2>/dev/null || pm2 start src/server.js --name tafiki-api
pm2 save >/dev/null
sleep 4
npm run check || true
for url in "$API_URL/api/health" "https://tafiki.com/" "https://tafiki.com/console" "https://tafiki.com/command/" "https://tafiki.com/marketers/"; do
  printf '%-36s %s\n' "$url" "$(curl -s -o /dev/null -w '%{http_code}' "$url")"
done
printf '\n\033[1;32m✔ Done.\033[0m Open https://tafiki.com/command and https://tafiki.com/console and sign in.\n'
echo "Backups are in ~/tafiki-backups/."
