# Browser extension — open items

## Store

Public in the [Chrome Web Store](https://chromewebstore.google.com/detail/mokun/khnpkbmlkeehkgmfbpclkmdommbjkpnn)
since 2026-12-16 (version 0.1.0).

- [x] Create the Chrome Web Store developer account and upload the release zip
      ([store/SUBMISSION.md](store/SUBMISSION.md)).
- [x] Put the store id (`khnpkbmlkeehkgmfbpclkmdommbjkpnn`) into `MOKUN_STORE_EXTENSION_ID`.
- [x] Ship a runtime release with it before the listing goes public: 1.0.1 does, 1.0.0 trusts
      only the development id `lhmpdiblijjdmcmpeeomjcggaflihpap`.
- [x] Host the privacy policy: <https://mokun.app/extension-privacy.html>.
- [ ] Have native speakers read the es / fr / ja / zh_CN listing and dashboard texts.
- [ ] Screenshots exist only for en and de; the other listings reuse the English ones.
- [ ] Publish on Edge Add-ons too (same zip).

## Not yet tried for real

- [ ] Chrome stable with the unpacked build: only Playwright's Chromium ran the end-to-end test
      (`extension-engine.chromium.test.ts`). The `favicon` permission and the missing host permissions
      are confirmed there only.
- [ ] Edge and Brave profiles.
- [ ] Windows and Linux: browser executable and profile lookup.
- [ ] The real opener: the runtime spawns the browser with the connect URL. The test opens the page
      itself.
- [ ] Finding a store-installed extension (the runtime knows the store id since 1.0.1).
- [ ] The whole path through the installed Mokun app: build, install, chat with `engine: "chrome"`.

## Known gaps on the chrome engine

- [ ] Downloads started in Chrome are not saved into the chat's folder (the relay answers
      `Browser.setDownloadBehavior` itself).
- [ ] Site permissions, cookie import and the clipboard permission do nothing: the extension refuses
      `Browser.setPermission` / `grantPermissions` and the cookie writers. So the network guard's
      local-network permission grant is also skipped.
- [ ] Frame-level `find` and pick fail in out-of-process iframes: the relay serves second DevTools
      sessions as aliases of the tab's session, which do not reach OOPIF targets.
- [ ] Every action costs about 300 ms more through the relay, and the pane's learned deadlines (5 s
      prior) also cover the chrome engine. Consider a separate op class for it.
- [ ] Zoom and device emulation are refused (they would resize the user's window).
- [ ] The Mokun clients show nothing about the chrome engine: there is no indicator that Chrome is
      connected and no mirror of what the agent does there.
- [ ] With a stored pairing the connect page skips the tab choice, so a tab is shared only by dragging
      it into Mokun's group. The Connections page could list the free tabs (`TabPicker.candidates`)
      with a button to hand one over.
- [ ] Playwright's own console output is not redacted for relay secrets (Mokun's errors are).

## Hardening ideas

- [ ] The refused CDP methods are a deny list (`src/cdpPolicy.ts`). An allow list of the domains
      Mokun uses (Page, Runtime, DOM, Input, Network reads, Fetch, Emulation, Accessibility, Log, …)
      would also hold against methods Chrome adds later.
- [ ] Page scripts the agent runs (`evaluate`) can still write that site's own cookies and storage
      (`document.cookie`, `localStorage`). This is by design, like any script on the page; HttpOnly
      cookies and other sites stay out of reach.
- [ ] Decide whether chrome calls should also skip some site categories by default (banking, health,
      …) the way Claude in Chrome does, beyond the per-engine permission rules.

## Later

- [ ] Firefox: no `chrome.debugger`, so it needs its own driver (content scripts, `tabs`,
      `captureVisibleTab`) with fewer actions.
