# Localization

Mokun's UI ships in English (base), German, Spanish, French, Japanese and Simplified Chinese. Six
surfaces carry translated text, and every language must read the same on all of them:

| Surface                                                            | Where the strings live                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mac app, iOS Companion, share extension, shared kit                | String Catalogs: `packages/swift-gui/Mokun/{Localizable,InfoPlist}.xcstrings`, `packages/ios-gui/MokunCompanion/{Localizable,InfoPlist}.xcstrings`, `packages/ios-gui/MokunShare/Localizable.xcstrings`, `packages/MokunGUIKit/Sources/MokunGUIKit/Localizable.xcstrings` |
| Android Companion                                                  | Android XML string catalogs: `packages/android-gui/app/src/main/res/values*/strings*.xml` (`values` is English, `values-b+zh+Hans` is `zh-Hans`)                                                                                                                          |
| Tauri (Windows / Linux)                                            | one file per UI area, all languages side by side: `apps/tauri-gui/src/i18n/catalogs/sections/<area>.ts`                                                                                                                                                                   |
| Browser extension (Chrome, Edge, Brave)                            | `chrome.i18n` catalogs: `apps/browser-extension/public/_locales/<lang>/messages.json` (`zh_CN` is the glossary's `zh-Hans`)                                                                                                                                               |
| Runtime display text (step labels, notices, questions, stop lines) | `packages/runtime/src/display-catalog/*-<locale>.ts`, resolved per client from `X-Mokun-Ui-Locale` (`contracts/ui-locale.json`)                                                                                                                                           |
| Design chrome                                                      | `packages/runtime/src/design/design-locale-strings.ts`, `design/design-output-type-copy.ts`                                                                                                                                                                               |

A message the runtime sends that a user reads is never a fixed English sentence on the wire: it is a display
phrase (`display-catalog/status-prose-*.ts`, key beside its args) whose base rendering fills the legacy text
field. Action results (`getChatgptPlanStatus`, the Design methods, plan answers) carry the phrase as the
runtime-only `displayPhrases` and the IPC layer shows it in the caller's language; state frames carry it as
notice `phrases` or step `phrases` (a tool row failed by a provider failure, a generation failure notice). Clients
render `error` / `text` as they always did, so a client without a language keeps the English text.
A visible turn discard (`discardVisibleAssistantTurn`) takes a `DiscardReason` (`discardReason("discard.…")`): the
phrase rides the `turn_discarded` event beside the English `reason`, and the notice and the failed tool row render
it; a silent discard passes no reason.
Model-facing text and a provider's own error body stay as they are.

## The glossary is the contract

Each catalog language has `contracts/l10n-glossary/<locale>.json`:

- `register` — form of address and sentence form for buttons, labels and help text.
- `style` — typography (quotes, dashes, ellipsis, spaces before punctuation, CJK–Latin spacing),
  plural handling and the platform words that differ between Apple and Windows/Linux.
- `terms` — one translation per product concept (`id` from `contracts/l10n-glossary/terms.json`).
- `checks` — regular expressions for wordings and typography the language must not use, optionally limited to
  a surface (`android`, `apple`, `tauri`, `extension`, `runtime`) and with an `except` pattern.

`scripts/release/l10n-glossary.inventory.test.mjs` enforces it: every catalog language has a glossary,
every concept of `terms.json` has a translation in every glossary, and no translated string on any surface
trips a check. `node scripts/release/l10n-catalog-strings.mjs [locale] [surface]` lists what a change still
violates.

Translate and review against the glossary, never against another surface's current text: when the glossary
and a catalog disagree, the catalog is wrong. When a new product concept appears, add it to `terms.json` and
give it a translation in every glossary in the same change — the test fails until every language has one.

`neverInUi` in `terms.json` lists team words (hand off, provenance, delta, drift) that no English UI string
of the Mac/iOS catalogs, the Tauri sections or the runtime display catalog may contain; the same test fails
on a match and the entry's `use` names the plain wording. Add only words with no legitimate UI use (not
repo, token, merge or commit).

## Editing a String Catalog

Every `xcodebuild` of a target with `SWIFT_EMIT_LOC_STRINGS` rewrites its String Catalogs: it sorts the keys
in its own order, marks keys the source no longer uses `"extractionState": "stale"`, and copies each
call site's `comment:` argument into the key's `comment` (several call sites joined by a newline). A
catalog committed in any other form shows up as a diff after the next build, in every session that shares
the tree. So when a script or a hand edit changes a `.xcstrings`, build that target once and commit the form
Xcode wrote, together with the change that needed the strings.

A catalog diff that is only that sync belongs to no one's change. `node scripts/release/xcstrings-sync-check.mjs`
decides it: `sync` when keys and translations equal `HEAD` and every new comment appears as a `comment:`
argument in a committed Swift file. Then whoever finds it commits it on its own
(`l10n(mac): commit the Xcode-synced string catalog`) instead of leaving it in the tree. `not sync` lists
the keys that belong to someone's change — added or removed keys, changed translations, comments only an
uncommitted edit carries — and the file stays out of your commit.

## Adding a language

1. **Glossary first.** Copy an existing `contracts/l10n-glossary/<locale>.json`, keep the `id`s and decide
   `register`, `style`, every `terms` entry and the `checks` with a native speaker. Platform words (Edit menu,
   Settings, keys) come from Apple's and Microsoft's localization of that language.
2. **Contract.** Add the tag to `contracts/ui-locale.json` `locales`, to `DISPLAY_LOCALES` in
   `packages/runtime/src/utils/display-locale.ts`, and to `ANDROID_LOCALE_DIRS` and `LOCALE_ALIASES` in
   `scripts/release/l10n-catalog-strings.mjs`.
3. **Runtime.** Add `notices-`, `harness-blocks-`, `step-titles-`, `step-titles-action-`, `step-titles-outcome-`, `step-titles-running-`, `step-prose-`, `status-prose-`, `explore-prose-`,
   `ask-prose-`, `result-prose-`, `outcome-prose-`, `catalog-copy-`, `agent-diagnostics-`, `agent-refusal-prose-` and `speech-terms-<locale>.ts` in `display-catalog/`
   (and the `agent-grants-`, `agent-templates-`, `agent-triggers-` files, registered in `agent/agent-runs/`) and register them in `notices.ts`,
   `harness-blocks.ts`, `step-phrases.ts`, `catalog-copy.ts` and `speech-terms.ts`; add the language's rows to the design chrome
   tables above (`design-locale-strings.ts`, `design-output-type-copy.ts`). The display-catalog tests pin
   completeness.
4. **Tauri.** Add the tag to `UI_CATALOG_LOCALES` (`apps/tauri-gui/src/i18n/ui-locales.ts`) and a block for
   it in every `sections/<area>.ts` (`catalogs.test.ts` checks keys, CLDR plural forms and placeholders).
5. **Apple.** Add the region to `knownRegions` of both Xcode projects and translate all String Catalogs
   (Mac, Companion, share extension, MokunGUIKit, both `InfoPlist` catalogs). Use the same plural
   substitutions as English (never "Rows: 3" workarounds). `xcodebuild -exportLocalizations` rewrites the
   catalogs; commit its synced form.
6. **Browser extension.** Add `apps/browser-extension/public/_locales/<dir>/messages.json` and the store
   text `apps/browser-extension/store/listing/<dir>.md`. Where Chrome's folder name differs from the tag
   (`zh_CN`), add it to `EXTENSION_LOCALE_DIRS` in `scripts/release/l10n-catalog-strings.mjs`.
7. **Android.** Add the tag to `packages/android-gui/app/src/main/res/xml/locales_config.xml` and to
   `UiLocale.locales` (plus `resolve` if the tag has a script or region), add
   `res/values-<qualifier>/strings*.xml` and `packages/android-gui/store/listing/<Play language>/`, and
   raise the count of translated resource folders in `scripts/android-boundary.test.mjs`.
8. **Check.** `node scripts/release/l10n-catalog-strings.mjs <locale>` until it prints nothing, then
   `npm test` and the Android unit tests. The language lists of every client are pinned to the contract
   (`scripts/release/ui-locales.inventory.test.mjs` and the clients' own tests), so a missed list fails. A
   native read-through of the running apps is still required: the checks catch drift and typography, not
   tone.
