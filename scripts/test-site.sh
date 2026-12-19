#!/usr/bin/env bash
# The Tafiki TEST SITE: a second, separate copy of the platform on the same server, for trying updates before they go live.
#
#   Members   https://test.tafiki.com
#   CMEs      https://test.tafiki.com/cme
#   Console   https://test.tafiki.com/console   (same console path as the live site)
#
# It has its own folder (~/tafiki-test), its own database (tafiki_test), its own background process (tafiki-test-api,
# port 4100), its own sign-in cookies and its own web address. Nothing in it reads or writes the live site or database.
# It holds NO payment, Smile ID, email, SMS or WhatsApp keys, so it cannot move money, bill an ID check or message anyone.
# Its emails are kept in the test console (Email Correspondence) and are never sent.
#
#   sudo bash ~/tafiki-platform/scripts/test-site.sh setup      first time, as root (from the LIVE folder)
#   bash ~/tafiki-test/scripts/test-site.sh update [branch]      bring the test site up to date (default branch: main)
#   sudo bash ~/tafiki-platform/scripts/test-site.sh copy-data   replace the test data with a fresh copy of the live data
#
# No key, password or token is ever printed.
set -Eeuo pipefail

HOST="${TEST_HOST:-test.tafiki.com}"
PORT_T=4100
DB_T=tafiki_test
PM=tafiki-test-api
SELF="$(cd "$(dirname "$0")/.." && pwd)"
trap 'printf "\n\033[1;31m✖ Stopped at step line %s. The live site and live database were not changed. Send me a screenshot.\033[0m\n" "$LINENO" >&2' ERR
SKIP=",${TEST_SITE_SKIP:-},"                 # for trying this script off the server: dns,web
step() { printf '\n\033[1;32m▶ %s\033[0m\n' "$1"; }
die()  { printf '\n\033[1;31m✖ %s\033[0m\n' "$1" >&2; exit 1; }
envget() { { grep -m1 "^$2=" "$1" 2>/dev/null || true; } | cut -d= -f2- | tr -d '\r' | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'\$/\1/"; }
SQL() { mysql --protocol=socket -uroot "$@"; }
set_meta() { # point the test pages at the test site's own backend
  sed -i "s#<meta name=\"tafiki-api\" content=\"[^\"]*\">#<meta name=\"tafiki-api\" content=\"https://$HOST\">#" "$1/web/index.html" "$1/web/cme/index.html"
  grep -q "name=\"tafiki-api\" content=\"https://$HOST\"" "$1/web/index.html" || die "Could not point the test website at https://$HOST"
}
is_test_copy() { grep -q '^SITE_MODE=test$' "$1/api/.env" 2>/dev/null; }
links() {
  local cp; cp="$(envget "$TEST/api/.env" CONSOLE_PATH)"; cp="${cp:-/console}"
  printf '\n  Members   https://%s\n  CMEs      https://%s/cme\n  Console   https://%s%s\n\n' "$HOST" "$HOST" "$HOST" "$cp"
}
checks() {
  local a b
  # asked on this server itself, so the answer does not wait for the new address to reach its lookup
  a="$(curl -s -o /dev/null -m 20 --resolve "$HOST:443:127.0.0.1" -w '%{http_code}' "https://$HOST/" || true)"
  b="$(curl -s -m 20 --resolve "$HOST:443:127.0.0.1" "https://$HOST/api/health" | head -c 60 || true)"
  echo "  Website: HTTP $a"; echo "  Backend: ${b:-no answer}"
  case "$b" in *'"ok":true'*) [ "$a" = 200 ] && echo "  TEST SITE: working" || echo "  TEST SITE: backend works, website did not answer 200";; *) echo "  TEST SITE: not answering yet. Send me a screenshot.";; esac
}

need_root() { [ "$(id -u)" = 0 ] || die "Run this as root: sudo bash $0 $1"; }
find_places() { # run from the LIVE folder, as root
  LIVE="$SELF"
  is_test_copy "$LIVE" && die "Run this from the live folder: sudo bash ~/tafiki-platform/scripts/test-site.sh $1"
  [ -f "$LIVE/api/.env" ] || die "No api/.env in $LIVE: this is not the live folder."
  OWNER="$(stat -c %U "$LIVE")"
  HOME_O="$(getent passwd "$OWNER" | cut -d: -f6)"
  TEST="${TEST_DIR:-$HOME_O/tafiki-test}"
  LIVE_DB="$(envget "$LIVE/api/.env" DB_NAME)"; LIVE_DB="${LIVE_DB:-tafiki}"
  [ "$LIVE_DB" != "$DB_T" ] || die "The live database is already called $DB_T. Nothing was changed."
  [ "$TEST" != "$LIVE" ] || die "The test folder cannot be the live folder."
}
as_owner() { if [ "$OWNER" = "$(id -un)" ]; then bash -lc "$1"; else runuser -l "$OWNER" -c "$1"; fi; }
open_db() { SQL -e 'select 1' >/dev/null 2>&1 || die "Could not open MariaDB as root. Nothing was changed. Send me a screenshot."; }
copy_live_data() { # read-only on the live database; writes only to the test database
  step "Copying the live data into the test database ($DB_T)"
  mysqldump --protocol=socket -uroot --single-transaction --no-tablespaces --routines "$LIVE_DB" | SQL "$DB_T" || die "The copy did not finish. The live database was only read and is unchanged. Send me a screenshot."
  SQL "$DB_T" -e 'DELETE FROM sessions' 2>/dev/null || true   # nobody is signed in on the test site to begin with
  echo "✔ Test data is a copy of the live data as of $(date '+%d %b %Y %H:%M'). The live database was only read."
}

setup() {
  need_root setup; find_places setup
  command -v nginx >/dev/null || [[ $SKIP == *,web,* ]] || die "Nginx is not installed here."
  as_owner 'command -v pm2 >/dev/null && command -v npm >/dev/null' || die "pm2 or npm was not found for user $OWNER."

  step "1/8 Checking the web address $HOST"
  if [[ $SKIP != *,dns,* ]]; then
    local ip; ip="$({ getent ahostsv4 "$HOST" || true; } | awk 'NR==1{print $1}')"
    # a new record can take up to half an hour to reach this server's own lookup: ask public DNS directly as well
    [ -n "$ip" ] || ip="$({ curl -s -m 15 -H 'accept: application/dns-json' "https://cloudflare-dns.com/dns-query?name=$HOST&type=A" || true; } | grep -o '"data":"[0-9.]*"' | head -1 | cut -d'"' -f4)"
    if [ -z "$ip" ]; then
      echo "  $HOST does not exist yet. At your domain registrar, add this DNS record, then run this command again:"
      echo "     Type A · Name: ${HOST%%.*} · Value: $({ getent ahostsv4 tafiki.com || true; } | awk 'NR==1{print $1}') (the same IP address as tafiki.com)"
      die "Nothing was changed."
    fi
    echo "✔ $HOST points to $ip"
  fi

  step "2/8 A separate folder for the test site ($TEST)"
  if [ ! -d "$TEST/.git" ]; then
    as_owner "git clone -q '$LIVE' '$TEST'"
    # same GitHub address as the live folder (copied inside the file, never shown)
    local url_line; url_line="$(grep -m1 -E '^[[:space:]]*url = ' "$LIVE/.git/config" || true)"
    if [ -n "$url_line" ]; then
      URL_LINE="$url_line" awk '/^[[:space:]]*url = /{print ENVIRON["URL_LINE"];next}{print}' "$TEST/.git/config" > "$TEST/.git/config.new"
      mv "$TEST/.git/config.new" "$TEST/.git/config"; chown "$OWNER": "$TEST/.git/config"
    fi
  fi
  as_owner "cd '$TEST' && git fetch -q origin && git reset -q --hard origin/main" || echo "  ! Could not reach GitHub just now: using the code already on this server."
  echo "✔ Folder ready"

  step "3/8 A separate database ($DB_T)"
  open_db
  if [ ! -f "$TEST/api/.env" ]; then
    local pass jwt k line
    pass="$(openssl rand -hex 24)"; jwt="$(openssl rand -hex 48)"
    SQL <<SQLEND
CREATE DATABASE IF NOT EXISTS \`$DB_T\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '$DB_T'@'localhost' IDENTIFIED BY '$pass';
ALTER USER '$DB_T'@'localhost' IDENTIFIED BY '$pass';
GRANT ALL PRIVILEGES ON \`tafiki\\_test\`.* TO '$DB_T'@'localhost';
FLUSH PRIVILEGES;
SQLEND
    ( umask 077
      cat > "$TEST/api/.env" <<ENVEND
# TEST SITE settings ($HOST). Written by scripts/test-site.sh. Keep every payment, Smile ID, email, SMS and
# WhatsApp key EMPTY here unless it is a TEST or SANDBOX key: this copy must never move money or message real people.
SITE_MODE=test
NODE_ENV=production
PORT=$PORT_T
APP_URL=https://$HOST
API_URL=https://$HOST
CORS_ORIGINS=https://$HOST
COOKIE_DOMAIN=
COOKIE_PREFIX=tft
DB_NAME=$DB_T
DB_USER=$DB_T
DB_PASSWORD=$pass
JWT_SECRET=$jwt
MAIL_SEND=off
SMTP_HOST=
SMILE_ENV=sandbox
SMILE_PARTNER_ID=
SMILE_API_KEY=
PAYSTACK_SECRET_KEY=
PAYSTACK_PUBLIC_KEY=
FLW_SECRET_KEY=
TERMII_API_KEY=
ANTHROPIC_API_KEY=
WHATSAPP_TOKEN=
BACKUP_HOME=$HOME_O/tafiki-test-backups
DUMP_DIR=$HOME_O/tafiki-test-backups
ENVEND
      # the same everyday behaviour as the live site (none of these is a key or password)
      for k in DB_CLIENT DB_HOST DB_PORT CONSOLE_PATH MAIL_FROM MAIL_REPLY_TO SUPPORT_EMAIL CME_ID_CHECK CME_AUTO_APPROVE ID_NAME_MATCH MANUAL_TRANSFERS RELEASE_AFTER_HOURS OTP_REQUIRED; do
        line="$(grep -m1 "^$k=" "$LIVE/api/.env" || true)"; if [ -n "$line" ]; then printf '%s\n' "$line" >> "$TEST/api/.env"; fi
      done
    )
    chown "$OWNER": "$TEST/api/.env"; chmod 600 "$TEST/api/.env"
    echo "✔ Database, its own login and the test settings were created (no live key was copied)"
  else
    is_test_copy "$TEST" || die "$TEST/api/.env exists but is not a test-site file. Nothing was changed."
    echo "✔ Already set up: kept as it is"
  fi

  if [ "$(SQL -N -e "select count(*) from information_schema.tables where table_schema='$DB_T'")" = 0 ]; then copy_live_data
  else echo "✔ The test database already has data: kept (use copy-data for a fresh copy)"; fi

  step "4/8 Installing the test backend"
  set_meta "$TEST"; chown "$OWNER": "$TEST/web/index.html" "$TEST/web/cme/index.html"
  as_owner "cd '$TEST/api' && npm ci --omit=dev --no-audit --no-fund >/dev/null && npm run -s migrate >/dev/null" || die "Could not install the test backend. The live site is untouched. Send me a screenshot."
  echo "✔ Installed"

  step "5/8 Starting it ($PM on port $PORT_T)"
  as_owner "cd '$TEST/api' && if pm2 describe $PM >/dev/null 2>&1; then pm2 restart $PM --update-env >/dev/null; else pm2 start src/server.js --name $PM >/dev/null; fi && pm2 save >/dev/null"
  sleep 4
  curl -s -m 10 "http://127.0.0.1:$PORT_T/api/health" | grep -q '"ok":true' && echo "✔ The test backend is running" || die "The test backend did not start. The live site is untouched. Run: pm2 logs $PM --lines 30 --nostream and send me a screenshot."

  if [[ $SKIP != *,web,* ]]; then
    step "6/8 Web address in Nginx"
    local conf=/etc/nginx/conf.d/tafiki-test.conf
    [ -d /etc/nginx/sites-available ] && conf=/etc/nginx/sites-available/tafiki-test
    if [ ! -f "$conf" ]; then
      cat > "$conf" <<NGINXEND
# Tafiki TEST SITE. Separate from the live site; written by scripts/test-site.sh
server {
  listen 80;
  server_name $HOST;
  root $TEST/web;
  index index.html;
  client_max_body_size 25m;
  add_header X-Robots-Tag "noindex, nofollow" always;   # keep the test site out of Google
  location /api/ { proxy_pass http://127.0.0.1:$PORT_T; proxy_set_header Host \$host; proxy_set_header X-Forwarded-For \$remote_addr; proxy_set_header X-Forwarded-Proto \$scheme; }
  location /webhooks/ { proxy_pass http://127.0.0.1:$PORT_T; proxy_set_header Host \$host; proxy_set_header X-Forwarded-For \$remote_addr; proxy_set_header X-Forwarded-Proto \$scheme; }
  location /cme/ { try_files \$uri \$uri/ /cme/link.html; }
  location / { try_files \$uri \$uri/ /index.html; }
}
NGINXEND
      [ -d /etc/nginx/sites-enabled ] && ln -sf "$conf" /etc/nginx/sites-enabled/tafiki-test
      if ! nginx -t >/dev/null 2>&1; then rm -f "$conf" /etc/nginx/sites-enabled/tafiki-test; die "Nginx did not accept the test address, so it was removed again. The live site is untouched. Send me a screenshot."; fi
      systemctl reload nginx; echo "✔ $HOST added (the live site's Nginx file was not touched)"
    else echo "✔ Already there: kept as it is"; fi

    step "7/8 Padlock (free SSL certificate)"
    if command -v certbot >/dev/null && certbot --nginx -d "$HOST" --non-interactive --redirect --keep-until-expiring >/dev/null 2>&1; then echo "✔ https://$HOST is secured"
    else echo "  ! The certificate was not issued automatically. Run this yourself, then open the links:  certbot --nginx -d $HOST"; fi
  fi

  step "8/8 Checking"
  [[ $SKIP == *,web,* ]] || checks
  echo; echo "The test site is separate from tafiki.com. Its links:"; links
  echo "Sign in with the same email and password as on the live site (the accounts were copied)."
  echo "To update the test site later, as $OWNER:  bash ~/tafiki-test/scripts/test-site.sh update"
}

copy_data() {
  need_root copy-data; find_places copy-data
  is_test_copy "$TEST" || die "The test site is not set up yet. Run: sudo bash $0 setup"
  open_db
  echo "This deletes everything in the TEST database ($DB_T) and replaces it with a copy of the live data."
  echo "The live database is only read, never changed."
  local answer=""; read -r -p "Type COPY to go ahead, or press Enter to stop: " answer </dev/tty || answer=""
  [ "$answer" = "COPY" ] || { echo "Stopped. Nothing was changed."; exit 0; }
  as_owner "pm2 stop $PM >/dev/null 2>&1 || true"
  SQL -e "DROP DATABASE IF EXISTS \`$DB_T\`; CREATE DATABASE \`$DB_T\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
  copy_live_data
  as_owner "cd '$TEST/api' && npm run -s migrate >/dev/null && pm2 restart $PM --update-env >/dev/null"
  sleep 4; [[ $SKIP == *,web,* ]] || checks
}

update() { # as the site's own user, from the TEST folder; never touches the live folder or database
  TEST="$SELF"
  is_test_copy "$TEST" || die "This is not the test copy. Use: bash ~/tafiki-test/scripts/test-site.sh update"
  local br="${1:-main}"
  [[ "$br" =~ ^[A-Za-z0-9._/-]+$ ]] || die "That branch name is not valid."
  step "Updating the TEST site from '$br'"
  cd "$TEST"
  git fetch -q origin || die "Could not reach GitHub. Nothing was changed."
  git rev-parse -q --verify "origin/$br" >/dev/null || die "There is no branch called '$br' on GitHub. Nothing was changed."
  git reset -q --hard "origin/$br"
  set_meta "$TEST"
  cd "$TEST/api"
  npm ci --omit=dev --no-audit --no-fund >/dev/null
  npm run -s migrate
  pm2 restart "$PM" --update-env >/dev/null
  sleep 4
  echo "✔ Test site is now on: $(git log -1 --format='%h %s' | cut -c1-80)"
  checks; links
}

main() {
  case "${1:-}" in
    setup) setup ;;
    copy-data) copy_data ;;
    update) shift; update "${1:-main}" ;;
    *) sed -n '2,17p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
  esac
}
main "$@"; exit 0
