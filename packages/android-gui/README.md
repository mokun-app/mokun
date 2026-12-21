# Mokun Companion for Android

Native Android client (Kotlin, Jetpack Compose) for pairing with a Mokun host on the local network, with the feature set of the iPhone Companion. `applicationId` `app.mokun.companion`, minSdk 31, targetSdk 37.

This is the scaffold: an edge-to-edge activity with one quiet placeholder screen on top of the module structure, the generated design tokens and the contract-driven rules module. Rules for contributors are in [`AGENTS.md`](AGENTS.md).

## Requirements

- JDK 25 (the build's toolchain; the Android Studio runtime works).
- Android SDK with platform `android-37.0` and build-tools `37.0.0`, found through `ANDROID_HOME` or `local.properties` (`sdk.dir=...`, git-ignored). Without an SDK only `:kit` is configured.
- Node (see `.nvmrc`) for the token generators and the boundary test.

## Build

```sh
cd packages/android-gui
./gradlew :kit:test :app:assembleDebug
```

The Gradle wrapper is pinned by checksum and every dependency by `gradle/verification-metadata.xml`.

## Layout

| Module    | Holds                                                           |
| --------- | --------------------------------------------------------------- |
| `app`     | Activity, navigation, manifest and resources                    |
| `design`  | Generated colour and motion tokens, theme, fonts, icons         |
| `client`  | Transport, pairing, state stream, offline store                 |
| `speech`  | Audio routes, recognition, speech output                        |
| `kit`     | Pure JVM rules; tests read `contracts/` and the iPhone fixtures |
| `testing` | Fake gateway, fixtures, Compose test helpers                    |

Colours, motion and icon codepoints are generated from `contracts/`; run `npm run palette:generate`, `npm run motion:generate` and `npm run android-glyphs:generate` after editing a contract. Prose is set in TeX Gyre Pagella and symbols in Phosphor, both staged at build time from `apps/tauri-gui/src/ui/theme/fonts` with their licences.
