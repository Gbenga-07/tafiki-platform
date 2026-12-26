# Tafiki platform: notes for Claude

This repository runs tafiki.com: the public website, the investor portal, the FOODCORE Mart portal and the admin console, plus the API behind them.

## Layout
- `web/index.html`: the whole website as one file (with `web/img/`). It runs in **demo mode** when the `<meta name="tafiki-api" content="">` tag near the top is empty, and in **live mode** when it holds the API address (`https://api.tafiki.com`).
- `web/welcome/index.html`: the FOODCORE welcome page (tafiki.com/welcome). Every time plain tafiki.com is opened or refreshed it shows first, and its button opens the home page (the owner's rule); the small script near the top of `web/index.html` ("Welcome page first") decides. Direct links, adverts, referrals, the console, the mart portal and the store app never see it. Keep that script away from the `tafiki-api` line, which the server edits.
- Public-page colours: the `tafiki-home-theme` block at the end of `web/index.html` (light backgrounds, dark green cards, deep green 3D buttons, orange accents only, Cormorant Garamond headings). It must never reach the member portal, mart portal or console.
- `api/`: Node 20 + Express + Knex. MariaDB/MySQL in production, SQLite for tests.
  - `api/.env.example`: every setting, with comments. The real `api/.env` lives only on the server.
  - `api/docs/deploy-interserver.md`: the manual deployment steps (Ubuntu VPS, Nginx, PM2, Certbot).
  - `api/docs/go-live-with-claude.md`: the owner's step-by-step plan for a test-mode launch, then going live.

## Member app (App Store and Play Store)
`app/member/`: the Tafiki Foodcore app (Capacitor 8, app id `com.tafiki.member`, publisher Tafiki Technology LLC). It serves members and marts: it opens the live site's portals (`https://tafiki.com/?app=member`), never the console; the site detects it by `TafikiMemberApp` in the browser name (`window.TFK_APP`). Builds run on GitHub Actions (`.github/workflows/member-app.yml`), not on the server. Signing keys live only in GitHub secrets. See `app/member/README.md`.

## Test site (test.tafiki.com)
A second, separate copy on the same server for trying updates before they go live: folder `~/tafiki-test`, database `tafiki_test`, PM2 process `tafiki-test-api` (port 4100), its own cookies (`COOKIE_PREFIX=tft`), Nginx file `tafiki-test`. Its `api/.env` has `SITE_MODE=test` and holds no payment, Smile ID, email, SMS or WhatsApp keys (only test or sandbox keys may ever go there). Its database is test data: a copy of the live data, safe to change.
- `sudo bash ~/tafiki-platform/scripts/test-site.sh setup`: first time, as root, from the live folder
- `bash ~/tafiki-test/scripts/test-site.sh update [branch]`: update the test site (as `tafiki`)
- `sudo bash ~/tafiki-platform/scripts/test-site.sh copy-data`: replace the test data with a fresh copy of the live data
Owner's rule: every update goes to the live site with the usual live update command. Use the test site first only when the owner specifically asks for that. Never point the test copy at the live database or give it live keys.

## HOB, the AI Head of Business (console)
People see it named **Head of Business** everywhere: the panel, the menu, its emails (the owner's choice). HOB is the name in the code only; do not show "HOB" to users. It always says it is an AI assistant.
The console assistant is HOB (`api/src/lib/hob.js`, routes in `api/src/routes/adminHob.js`, tables `hob_actions` and `hob_reports`). It needs `ANTHROPIC_API_KEY` in `api/.env`. The owner's specification sets what it may do:
- It reads live data through tools and reports: answers in the console panel, a daily brief and a Monday business report emailed to the team only (addresses: HOB's own, else the owner alert addresses). Figures in reports are read by code; the model only words the priorities.
- It changes one thing: it can **prepare** a mart set-up when a Super Admin instructs it and gives the name, address, city and state. Nothing is created until a Super Admin taps Confirm on the card; the set-up then runs through `api/src/lib/newpackage.js`, the same code as Console > Packages. Members and CMEs are emailed only if the admin said to announce it.
- It never moves money, signs anything, changes prices, rates or Terms, admits members, overrides an identity check, edits records, deletes data or contacts members, CMEs or marts. Do not add a tool that does any of these without the owner's say-so in his own words.
- The pause switch (Super Admin, in the HOB panel) stops answers, confirmations and reports.
- Console > HOB Reports (`admin-hob`, `window.faHob` in `web/index.html`) shows the same figures as charts, live and for every report sent, with HOB's settings. Charts in the emails are the `bars` and `columns` blocks in `api/src/lib/mailer.js`: plain table cells, so they show in every email app. Keep pictures and scripts out of them.

## Commands (run in `api/`)
- `npm ci --omit=dev`: install
- `npm run migrate`: create or update tables
- `npm run create-admin`: first Super Admin (reads SUPERADMIN_* from .env, or `npm run create-admin -- "Name" email password`)
- `npm run check`: checks database, keys and third-party accounts without printing secrets
- `npm test`: tests on SQLite. `npm run test:mysql`: the same tests on MariaDB (needs a test database user)
- `pm2 start src/server.js --name tafiki-api`, `pm2 restart tafiki-api`, `pm2 logs tafiki-api`

## Rules when working on the server
1. **Secrets.** Never print, echo, cat, log or commit `api/.env` or any key, password or token. To change a secret, ask the owner to edit `api/.env` himself with `nano`. Do not ask for keys in chat. Use `npm run check` to confirm settings.
2. **Test before live.** Use Paystack test keys (`sk_test_`), `SMILE_ENV=sandbox`, and leave `TERMII_API_KEY` and `SMTP_HOST` empty until the owner says, in his own words, to go live.
3. **Money and data.** Never insert, edit or delete payments, holdings, wallet transactions, withdrawals or payouts by hand in the database, except on a database the owner has said is test data. Back up (`mysqldump`) before any reset or migration.
4. **Ask first** before anything that cannot be undone: dropping a database, deleting files, changing DNS, firewall rules that could lock out SSH, or switching keys to live.
5. **Stay in scope.** Do not change the investment terms, payout formula, yearly membership fee or legal text. Those are set in the console by the owner and confirmed by counsel.
6. After code changes, run `npm test` and keep it at 0 failures before restarting.
7. The yearly cooperative membership fee (default ₦50,000) is charged only on a member's first stake payment of each membership year. It is never unit capital: it must not count toward capital, returns, payouts or redemptions, and it is non-refundable (see `api/src/lib/membership.js`).
8. Do not put the word "investor" in the mart portal or mart emails.
