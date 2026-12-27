# Mokun Companion (iOS)

Phone client for a Mac (or a Windows / Linux PC running the Tauri client) with the Mokun companion runtime enabled. **User setup:** [docs/ios-companion-setup.md](../../docs/ios-companion-setup.md).

## Build & run

- Open `MokunCompanion.xcodeproj` in Xcode. Min deployment: **iOS 26**, iPhone only.
- Before the first build, stage the offline Mermaid and KaTeX libraries: `./scripts/bundle-web-preview-assets.sh` (repo root). It copies `mermaid.min.js` and KaTeX (script, stylesheet, woff2 fonts; `MathAssetSchemeHandler` serves them to the math page) into the gitignored `MokunCompanion/WebAssets/`; the synchronized project group puts it at the root of the app bundle, where `MermaidRenderer` loads it — no CDN. Without it a ` ```mermaid ` block shows its source with a muted note instead of a diagram.
- Simulator: select any iPhone simulator and Run — no signing needed.
- CLI check: `xcodebuild -project MokunCompanion.xcodeproj -scheme MokunCompanion -destination 'generic/platform=iOS Simulator' build CODE_SIGNING_ALLOWED=NO` (the scheme resolves the local `MokunGUIKit` package; a bare `-target` build cannot find that module)

## Install on an iPhone

### Mokun team (Apple Developer Program)

The project signs automatically with the Mokun team (`DEVELOPMENT_TEAM` in the project), bundle ids `app.mokun.companion` and `app.mokun.companion.share`.

1. Xcode → Settings → Accounts → add an Apple ID that is a member of the team.
2. Plug in the iPhone, select it as run destination, Run. A development profile lasts a year, not seven days.
3. TestFlight: Product → Archive, then Distribute App → App Store Connect → Upload. Testers are added in App Store Connect; every field the app record needs is in [store/APP-STORE.md](store/APP-STORE.md).

### Free Apple ID (contributors outside the team)

1. Xcode → Settings → Accounts → add your Apple ID.
2. Target `MokunCompanion` → Signing & Capabilities → check "Automatically manage signing", pick your Personal Team, and change the bundle id to something unique (e.g. `dev.<yourname>.mokun-companion`).
3. Plug in the iPhone, select it as run destination, Run. On the phone: Settings → General → VPN & Device Management → trust your developer certificate.
4. The app expires after ~7 days — re-run from Xcode to re-sign. TestFlight needs the paid Developer Program.

## Notifications

Notifications are local (`CompanionNotifier.swift`); no push service backs them. They appear while the app is in front or in the short window iOS gives a backgrounded app; a run that ends while the app is suspended is announced when it reconnects.

## Offline reading and the outbox

The phone keeps what it has seen so it reads without the Mac (`ChatCache.swift`, `OfflineStore.swift`): the chat list (with code chats while the Mac allows them from the phone), each opened chat's transcript and plan, the activity sheet's step data, long message texts and pictures. While connected, in front and on a network that is neither metered nor in Low Data Mode, it also fetches the most recent chats ahead of need (`OfflinePrefetchPolicy`). Files live in Application Support, one folder per paired Mac, excluded from backups, under Data Protection `completeUntilFirstUserAuthentication`, trimmed to a byte budget by least recent use; removing a Mac deletes its folder and signs the phone out there (`HostSignOut.swift`, best effort). A text typed while the Mac is out of reach waits in the outbox (`Outbox.swift`) and is sent on reconnect, or retried with a growing pause while the connection stands, each chat's messages in order; a message the Mac refuses holds back only its own chat until it is edited or cancelled. A chat list the Mac answered with is complete: the stored files of a chat that was in the list and is not any more, nor among the `unlisted` ids beside it, are removed (never those of chats the list did not hold, such as agent runs opened from the inbox), and its waiting message stays above the composer to be copied or deleted; once the chat is listed again it shows there as not sent and goes out only when the person taps "Try again". A code chat listed as `unavailable` (the drive or share with its folder is not mounted on the computer) keeps its files and its waiting messages, which go out once the mark is gone; it reads from the stored copy and its repo's runtime is neither woken nor connected. Nothing announces the drive's return, so while a row carries the mark the list is read again when the drawer opens, the app returns or another chat opens, and at a growing pause while that chat is on screen. Attachments, edits, approvals and answers never queue.

## Before an App Store release

- **EULA addendum for the speech model.** The Companion ships Supertonic 3 (BigScience OpenRAIL-M, see `docs/License-Inventory.md`). Section 4(a) of that licence needs its Attachment A use restrictions in an agreement that governs use; Apple's standard EULA has no such clause. In App Store Connect → the app → App Information → License Agreement, add a custom EULA (or an addendum to the standard one) with the same paragraph the in-app model terms show (runtime display catalog, „Bedingungen für mitgelieferte Modelle“). Have someone with legal background read it once. The text, and every other App Store Connect field, is in [store/APP-STORE.md](store/APP-STORE.md).

## Connect

Mac Settings → Companion app → enable, allow other devices, then scan the one-time pairing QR in the app's "Add Mac" sheet (or paste its link). The QR carries the Mac's certificate fingerprint; every connection (HTTP, WebSocket, artifact web views) pins it in `CertificatePinning.swift`, no CA is trusted. `Info.plist` carries one ATS exception, for `ts.net`: ATS lets the self-signed certificate through on private addresses only, so a Mac reached over Tailscale is reached by its MagicDNS name (the pin still decides). A Mac saved by an older build shows "Pair again".

## Contract

`Fixtures/` holds golden JSON captured from a live companion (`/api/state`, `listSessions`, `peekSession`). Regenerate when `IPC_PROTOCOL_VERSION` bumps; `CompanionModels.swift` must decode them.
