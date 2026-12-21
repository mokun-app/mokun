# AGENTS.md — Android Companion (`packages/android-gui`)

Subordinate to the repo-root `AGENTS.md`. The Kotlin / Jetpack Compose client of the iPhone Companion's feature set: presentation plus API client only, business logic stays in `packages/runtime`. Behaviour comes from the Swift source (`packages/ios-gui`, `packages/MokunGUIKit`) and the shared tables in `contracts/`; read the Swift file before porting it.

## Modules (dependencies point down only)

- `app` Activity, navigation, feature packages, manifest. May import `design`, `client`, `speech`; only its tests import `testing`.
- `design` generated tokens, theme, type, icons; no protocol. Imports nothing from `client` or `speech`.
- `client` transport, pairing, state stream, offline store. `speech` audio routes and recognition. Both import `kit` only.
- `kit` pure JVM rules (`app.mokun.kit`), no `android.*` / `androidx.*`. Its tests read `contracts/` and `packages/ios-gui/Fixtures` through the `mokun.contracts` / `mokun.fixtures` system properties (`contractJson(name)`, `fixtureJson(name)` in `ContractFiles.kt`).
- `testing` fake gateway, fixtures, Compose test helpers.

The Android modules are included only when an SDK is found (`ANDROID_HOME`, `ANDROID_SDK_ROOT` or `local.properties`); `:kit:test` runs without one. `scripts/android-boundary.test.mjs` enforces the import rules, the 400-line file and 80-line function limits (generated `*.generated.kt` excluded) and the manifest, backup and locale contract.

## Rules that are easy to break

- **No hand-kept colour, motion number or icon codepoint.** Tokens in `design/.../tokens/*.generated.kt`, `app/.../palette.generated.xml` and `design/.../icons/UiGlyphs.generated.kt` come from `contracts/palette.json`, `contracts/motion.json` and `contracts/ui-actions.json`: edit the contract, run `npm run palette:generate`, `npm run motion:generate`, `npm run android-glyphs:generate`. The drift tests fail on stale output.
- **Fonts have one source**, `apps/tauri-gui/src/ui/theme/fonts`; `:design:stageFonts` copies them (and their licences) at build time. Do not add a second copy.
- **No dynamic colour.** `MokunTheme` fills Material 3 from our palette; Material is behaviour, not the brand.
- **Exact versions** in `gradle/libs.versions.toml`, every download verified through `gradle/verification-metadata.xml`. After a dependency change: `./gradlew --write-verification-metadata sha256 <the tasks CI runs>` and review the diff.
- **No new dependency** outside the plan's list without a decision; no account, telemetry or crash reporter.
- The adaptive icon, its monochrome layer and the notification icon are generated from the one drawing by `scripts/generate-app-icons.mjs`.

## Build and test

```sh
export ANDROID_HOME=/path/to/sdk JAVA_HOME=/path/to/jdk-25
cd packages/android-gui
./gradlew :kit:test                       # rules against contracts/, no SDK needed
./gradlew :design:testDebugUnitTest :app:testDebugUnitTest
./gradlew :app:assembleDebug              # app/build/outputs/apk/debug/app-debug.apk
npx vitest run scripts/android-boundary.test.mjs scripts/palette-generate.test.mjs scripts/motion-generate.test.mjs scripts/android-glyphs-generate.test.mjs scripts/android-icon-vector.test.mjs
```
