# Tafiki Foodcore (App Store and Play Store app)

The member portal and the FOODCORE Mart portal of tafiki.com as one phone app. Publisher: Tafiki Technology LLC (USA). The developer accounts on both stores must be organisation accounts in that company's name. App id: `com.tafiki.member`.

## How it works
- The app is a Capacitor 8 shell (`android/`, `ios/`) that opens `https://tafiki.com/?app=member`. It uses the same
  accounts, wallet and data as the website, so an update to the member portal reaches the app without a new store release.
- The site knows it is inside the app from the `TafikiMemberApp` marker in the browser name. In the app it opens on the
  member's account (or sign-in), never the public home page, hides the "Get the app" bar and never loads the Meta pixel
  (see `window.TFK_APP` in `web/index.html`).
- Paystack checkout and the Smile ID check open inside the app (`server.allowNavigation` in `capacitor.config.json`).
  Any other outside link opens in the phone's browser.
- With no connection the app shows `www/offline.html`.

## App lock and phone notifications
- **App lock** (Profile > App lock, in the app only): asks for Face ID, a fingerprint or the phone passcode at launch and after
  a minute in the background. The choice is kept on the phone (`tfk_lock`). Code: "app lock" block in `web/index.html`.
- **Phone notifications**: every notice that appears in a member's Notifications screen is also sent to their phone, subject
  line only. Codes and sign-in links are never sent. Server: `api/src/lib/push.js`, table `push_devices`, routes `/api/me/push`.
  It stays off until the keys exist:
  - Android: a Firebase project for `com.tafiki.member`. The text of its `google-services.json` goes into GitHub as the secret
    `GOOGLE_SERVICES_JSON`; its service-account JSON file goes on the server, with `FCM_SERVICE_ACCOUNT_FILE` pointing to it.
  - iPhone: an Apple push key (.p8) on the server, with `APNS_KEY_FILE`, `APNS_KEY_ID` and `APNS_TEAM_ID` in `api/.env`.

## Printing and downloads
There are no pop-up windows or browser downloads inside the app, so the site hands these to the phone:
- "Print or save as PDF" (Terms, signed agreement) calls the Printer plugin, which opens the phone's print screen.
- Statements and certificates are written to the app's temporary folder and passed to the share screen
  (Filesystem and Share plugins). See `printDoc` and `DL` in `web/index.html`.

## Look of the signed-in screens
Member and mart screens keep the website's plain light look, with soft motion added in the app (`html.app-in` styles in
`web/index.html`). The owner tried ribbons and a green header here and asked for both to be removed. The gold
edge (`#app-frame`) shows only on the opening, sign-in and lock screens. In the app `crisp()` darkens faint grey text and enlarges
labels under 12px by reading each style sheet once, so new styles get it too. The website itself is unchanged. The app draws behind the phone's notch and home bar, so anything new at the
top or bottom of a screen must use the safe-area variables the other `app-any` styles use.

## Launch screen
The first screen is `assets/splash.png`: emerald and gold artwork made in Figma (`assets/launch-art.png`) with the white Tafiki
logo. After `npm run assets`, the generated launch images are converted to JPEG (Android `res/drawable*/splash.jpg`, iPhone
`Splash.imageset/launch.jpg` used for every scale), which keeps the app about 40 MB smaller than the PNG versions.

## Folders
- `assets/`: icon and launch-screen masters. `npm run assets` regenerates every size for both phones.
- `store/`: store icons and screenshots, ready to upload.
- `android/`, `ios/`: the native projects.

## Building
Builds run on GitHub (`.github/workflows/member-app.yml`): Actions > Tafiki Foodcore app > Run workflow.
The Android test build (APK) is attached to the run. Signing keys are GitHub secrets, never files in this repository.

## Rules
- Never commit a keystore, `.p8`, `.p12` or provisioning profile.
- The app serves two kinds of account: members and FOODCORE Marts. A mart signs in (or registers with "Run a FOODCORE Mart") and
  gets the mart portal inside the same app. Never add the Tafiki Console to it.
- The word "investor" must not appear on mart screens or in mart notifications.
- Raise `versionCode` (android/app/build.gradle) and `CURRENT_PROJECT_VERSION` (iOS) for every store upload.
