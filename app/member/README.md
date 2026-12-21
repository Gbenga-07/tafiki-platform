# Tafiki Member (App Store and Play Store app)

The member portal of tafiki.com as a phone app. Publisher: FOODCORE Marts Limited (Nigeria). The developer accounts on both stores must be organisation accounts in that company's name. App id: `com.tafiki.member`.

## How it works
- The app is a Capacitor 8 shell (`android/`, `ios/`) that opens `https://tafiki.com/?app=member`. It uses the same
  accounts, wallet and data as the website, so an update to the member portal reaches the app without a new store release.
- The site knows it is inside the app from the `TafikiMemberApp` marker in the browser name. In the app it opens on the
  member's account (or sign-in), never the public home page, hides the "Get the app" bar and never loads the Meta pixel
  (see `window.TFK_APP` in `web/index.html`).
- Paystack checkout and the Smile ID check open inside the app (`server.allowNavigation` in `capacitor.config.json`).
  Any other outside link opens in the phone's browser.
- With no connection the app shows `www/offline.html`.

## Folders
- `assets/`: icon and launch-screen masters. `npm run assets` regenerates every size for both phones.
- `store/`: store icons and screenshots, ready to upload.
- `android/`, `ios/`: the native projects.

## Building
Builds run on GitHub (`.github/workflows/member-app.yml`): Actions > Tafiki Member app > Run workflow.
The Android test build (APK) is attached to the run. Signing keys are GitHub secrets, never files in this repository.

## Rules
- Never commit a keystore, `.p8`, `.p12` or provisioning profile.
- The app shows the member portal only. Do not add the console or the mart portal to it.
- Raise `versionCode` (android/app/build.gradle) and `CURRENT_PROJECT_VERSION` (iOS) for every store upload.
