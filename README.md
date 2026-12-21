# Tafiki Platform

This repository holds two separate things. They do not share files.

| Folder | What it is | Where it runs |
|---|---|---|
| `web/` | **The website**: tafiki.com, the member portal, the FOODCORE Mart portal and the Tafiki Console | The Tafiki server |
| `api/` | **The website's server** (accounts, payments, emails) | The Tafiki server |
| `scripts/` | Server helper scripts (updates, test site) | The Tafiki server |
| `app/member/` | **The Tafiki Foodcore phone app** (App Store and Play Store). See `app/member/README.md` | Built on GitHub, never on the server |
| `.github/workflows/member-app.yml` | The recipe that builds the phone app | GitHub |

## The phone app
- **App code:** everything under `app/member/` (`android/` is the Android app, `ios/` is the iPhone app, `assets/` the icon and
  launch-screen masters, `store/` the store icons and screenshots).
- **Complete app files:** every build is published under **Releases** on GitHub, named
  `Tafiki-Foodcore-<version>-build<number>-android-test.apk`. The signed Google Play bundle (`.aab`) and the App Store build
  are added there once the store accounts exist.
- The app shows the member portal from `web/`, so member screens are changed in `web/index.html`, not in the app folder.

## The website
Deployment guide for InterServer: `api/docs/deploy-interserver.md`. Updating the website never touches `app/`.
