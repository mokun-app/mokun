# Browser pane: UX analysis and target design

A before/after study of the browser pane over the runtime in
`packages/runtime/src/tools/browser-pane/`, compared with the browser panes of Claude Desktop (Code
tab) and ChatGPT (agent mode, Atlas). Three clients draw the pane and all of them are in scope:

- Mac: `packages/swift-gui/Mokun/Views/Chat/Browser*.swift`
- Tauri: `apps/tauri-gui/src/features/browser/`
- iOS Companion: `packages/ios-gui/MokunCompanion/BrowserPane*.swift`

All work packages are implemented on main (2026-11-16/17, runtime, Mac, Tauri and Companion); see
[Implementation status](#implementation-status) for what was built differently from the plan and
what is still open. The design questions were decided with the user (see [Decisions](#decisions)).

- **Boards:** open the pages in [boards/](boards/) in any browser. They are in German, like the
  conversation they came from.
  - [1-vorher-leerzustand.html](boards/1-vorher-leerzustand.html): today, pane open without a page
  - [2-vorher-agent-arbeitet.html](boards/2-vorher-agent-arbeitet.html): today, the agent drives
    the page
  - [3-nachher-startflaeche.html](boards/3-nachher-startflaeche.html): target, the launchpad
  - [4-nachher-agent-devtools.html](boards/4-nachher-agent-devtools.html): target, visible agent,
    agent dock and DevTools drawer
  - [5-analyse.html](boards/5-analyse.html): strengths, gaps, comparison, work packages
  - [6-agent-cursor.html](boards/6-agent-cursor.html): the agent cursor, directions, states and
    spec
- **Editable source:** [canvas/](canvas/) holds the design canvas as published to a private
  claude.ai Design artifact (`canvas.json` + one `.dc.html` per board). The boards above are
  generated from it with the canvas runtime stripped; edit the canvas, not the boards.

The "today" boards are rebuilt from the Swift source and its German String Catalog entries, not
from screenshots of the app, so spacing may differ slightly. The Claude Desktop and ChatGPT
columns are impressions from screenshots and public demos, not verified in detail. All sample
content (the "Lumen" app, `test@example.com`) is invented. Where the boards and this file
disagree, this file wins.

## Diagnosis

The runtime already knows almost everything the target needs; what is missing is mostly the
surface for it.

**Strong today**

- A real live pane (screencast with keyboard, mouse, tabs, find, zoom, downloads) the user can
  drive at any time.
- Element pick and area marking turn the page into chat references.
- Workflows record and replay click paths without a model; the agent uses them too
  (`run_workflow`, `list_workflows`).
- Native prompt cards over the page (dialogs, file chooser, passkey, HTTP auth, certificate
  warning); Esc answers them first.
- Per-domain cookie import and "sign out everywhere" with confirmation.
- Restraint where it counts: the zoom chip and the emulation bar appear only when they have
  something to say. The pane opens by itself only when the agent opens a page while the pane is
  hidden (`BrowserPaneState.revealSeq`), and never again in a chat where the user closed it
  (`BrowserPaneStore.swift`). Only the Mac does this today.
- Ports opened by this chat's own tasks count as the app under test
  ([browser-pane-dev-origins.ts](../../packages/runtime/src/tools/browser-pane/browser-pane-dev-origins.ts));
  other local services still ask.

**Gaps**

1. **Empty state is a dead end.** "Keine Seite geöffnet", although the runtime already knows the
   running dev server from the `shell_start` output. Claude Desktop offers a server list here.
2. **Overloaded header.** Up to 13 targets plus the tab strip; pick, area and workflows are
   icon-only and look alike.
3. **The agent is invisible on the page.** What it does is said twice as text (agent bar + caption
   pill), where it does it nowhere; the bar shifts the page down.
4. **No way to step in.** Stop ends the whole run (`cancelGeneration` on the Mac, the chat's own
   cancel in Tauri); there is no pause → continue for a login, a captcha or "let me click this".
   Meanwhile the user's input and the agent's actions reach the page side by side
   (`browser-pane-input-lane.ts`), with nothing deciding who drives.
5. **Diagnostics only for the agent.** Console and network are recorded per tab
   (`browser-pane-tab-logs.ts`), but no IPC method hands them to a client.
6. **Chat and page are decoupled.** Browser steps in the chat do not lead to the view they
   produced; `http(s)` links in the chat go to the default browser (`ChatLinkOpenPolicy` decides
   `openExternal`), not the pane.
7. **Dev server crash** shows only "page could not be opened", although the runtime knows which
   task held the port.
8. **No before/after after a code change.** `compare_to` in browser verify
   (`tools/browser-verify/style-compare.ts`) can compare pages; the pane does not show it.
9. **One reference at a time.** No review mode with several pins and notes sent together.
10. **Unclear scope.** Tabs belong to the chat, sign-ins to every chat; the UI says neither.
11. **Accessibility of the page.** The page arrives as an image; VoiceOver gets a label and help
    text for the page view (`BrowserPageInputView`), not its content. The runtime already builds
    an accessibility tree of the page for the agent (`browser-pane-snapshot.ts`).
12. **Client parity.** Tauri and the iOS Companion ignore `revealSeq`; their panes were not
    reviewed beyond that. Every work package below names all three clients.
13. **Two memories of visited addresses.** The pane's visits
    (`browser-pane-visits.ts`) live in memory only, per pane host, and are gone after a restart;
    the Canvas compare keeps its own list per workspace (`mokun.compareAddresses.<workspace>`,
    Mac and Tauri).

## Decisions

Decided on 2026-11-16. The recommended option was taken everywhere except P7, where the user chose
to build it now.

| Question                                                           | Decision                                                                                                                                                   | Not taken                                                                    |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| When does the agent cursor know its target?                        | A new `agentIntent` in the pane state, published as soon as the target is resolved; the action is **not** delayed.                                         | Slow the agent ~0.3–0.45 s per action; only show the last action afterwards  |
| What does the agent do while the user drives?                      | Its next page call waits (bounded) for "Weiter"; other tools keep running.                                                                                 | Answer page calls at once with "user is driving"; pause the whole run        |
| What happens when the user clicks or types during an agent action? | The first input switches to "Selbst steuern" by itself.                                                                                                    | Inputs keep going through side by side; lock the page to the user            |
| Where do recent pages come from?                                   | One runtime-owned store per project on disk, never for incognito chats; the Canvas compare list moves onto it.                                             | Memory only; drop the section                                                |
| How does the DevTools drawer sit?                                  | As an overlay over the lower page; the page viewport stays the same.                                                                                       | Shrink the viewport; a separate window                                       |
| What does the agent dock count?                                    | "Schritt x/y" only where the total is known (batch, Ablauf replay); otherwise the label of the current action.                                             | Always a count; label only                                                   |
| Agent cursor colour                                                | Fill `accentFill`, contour and label ink `onAccent` (light palette), frame / ring / trail `accent`.                                                        | `accent` fill with a cream contour (reads brown)                             |
| Name of "let me drive"                                             | **Selbst steuern** / **Weiter**; the cursor label says "pausiert". "Übernehmen" already means taking over a newer page version in Design (IPC `takeOver`). | Pausieren; keep Übernehmen                                                   |
| Agent steps in DevTools                                            | No tab: steps live in the chat card, the live step in the dock.                                                                                            | Keep an "Agent-Schritte" tab                                                 |
| Which running servers does the launchpad list?                     | Every listening port of this chat's tasks, each with "Öffnen"; no guessing by content type.                                                                | Only servers that answer HTML                                                |
| `revealSeq` in Tauri and the Companion                             | Both follow the Mac.                                                                                                                                       | Remove the reveal everywhere                                                 |
| Workflows (P7)                                                     | Build now: rename to "Abläufe", "Als Ablauf speichern" on the step card, an automation can run one.                                                        | Count usage first; leave as is                                               |
| Order                                                              | P5 → P1 → P4 → P2 + P3 → P6 → P8 → P7                                                                                                                      | P2 + P3 first; no order                                                      |
| When is the "before" of a page captured?                           | Automatically on the agent's first file write of a run, for the pane's active tab; per chat, never for incognito chats.                                    | Only by a "Vorher merken" button; the last browser verify; drop before/after |
| What does before/after show?                                       | Pictures and style differences in words, through the Canvas compare's result view.                                                                         | Pictures only                                                                |

## Target design

- **Launchpad** instead of the empty state: servers this chat started (open with one click),
  project scripts (start as a background task), recently visited pages of this project, and a few
  shortcuts. No hand-kept config file as in Claude Desktop.
- **Visible agent:** a cursor and a target frame on the page, and a floating dock (no layout
  shift) with the current action, **Selbst steuern** (the agent waits, the user drives, "Weiter"
  hands back) and Stop. The dock moves out of the way of the agent's target.
- **Slim header:** back, forward, reload, one address field with a server badge (`web :5173` +
  path), one segmented mode switch Bedienen · Element · Bereich, a device menu, More, full screen,
  close. Abläufe, zoom and downloads move into More.
- **DevTools drawer:** console and network for people, laid over the lower page, every row
  "An Chat".
- **Chat ↔ pane:** browser calls fold into one step card with a thumbnail and "In der Pane zeigen";
  references (element, area, console row) land as chips in the composer.
- **Tabs** with favicons and an agent badge on the tab the agent works in.

### Agent cursor

A familiar pointer, never mistaken for the user's own: a wide arrow with round corners and a
curved notch, filled with the light palette's `accentFill` (#EFB080), a contour in `onAccent` ink
(#3E352B, 1.8 pt) and a soft shadow,
plus a small `onAccent` label with a 1 px cream hairline and the `>_` from the app icon. The page's own colours do not follow the
app theme, so the cursor always uses the light-palette values: the dark contour carries it on
light pages, the apricot fill on dark ones. The target frame, the click ring and the drag trail are
lines and use `accent` (#BE742E). The label is the only brand moment; its underscore blinks like a
terminal caret while the agent waits. All colours come from the palette tokens, never as literals
in client code (the token ratchets in `swift-client-boundary.inventory.test.ts` and Tauri's
`tokens.test.ts` hold this).

- **Directions:** A arrow + label (chosen; of its three arrow shapes, Pummel, Kiesel and Blatt, Blatt won: the classic notch as a curve, soft like the rest of the app, still read as a pointer at 1×), B the logo's `>` turned into a tip (distinctive, but
  reads as a corner at 1×), C a dot (calm, but the click point is vague).
- **States:** moves (glides on a slight curve), aims (2 px frame + halo on the target), clicks (arrow
  at 92 %, one ring), types (arrow parks at 45 %, field frame + accent caret), drags or scrolls
  (dashed trail, direction in the label), waits (blinking `_`), user drives (grey, label
  "pausiert"), fades out after 1.5 s idle.
- **Timing:** the cursor follows `agentIntent` and never holds the agent back. When the action
  lands before the glide ends, the cursor jumps to the target and plays the click; it never
  animates after the page has already moved on.
- **Spec:** arrow 20 pt on a 24 grid, path `M5 4 L19 10.8 Q13.2 12.4 11 19 Z` drawn twice with round
  joins (ink stroke 6.6 pt under an apricot body with a 3 pt stroke), hotspot at the rounded tip
  (2.8 / 1.6); label 20 pt high, Inter 11 pt
  semibold, 14 / 16 pt right of and below the tip; fixed size in pane points, independent of page zoom. Glide
  180–320 ms by distance, ease-out (0.2, 0.8, 0.2, 1); click ring 280 ms once; fade 200 ms. Reduced
  motion: jump, no ring, no blinking.
- **Rules:** always colour + label; one agent cursor per tab, a sub-agent names itself in the label;
  decorative for VoiceOver (the agent dock announces); drawn as a SwiftUI `Path` / Tauri SVG, never
  an image asset, positioned from P2's target rectangle.

## Abläufe (today: Workflows)

Keep the mechanism: replay costs no tokens and does not drift, the agent uses it, typed text is
never stored and replay stops at password fields. What does not fit is a header button for a rare
action and three similar names ("Workflows" in the browser, "Automationen" for agents, "Code
workflows" for slash commands). Decided: the entry moves into More (P5), they are called
"Abläufe", the browser step card in the chat offers "Als Ablauf speichern", and an automation can
run an Ablauf as a step (P7).

## Work packages

Mechanisms, not special cases; check the named owner before adding a module (see
[AGENTS.md](../../AGENTS.md)). Each package covers Mac, Tauri and the iOS Companion.

- [x] **P5 Slim header.** Mode switch, device menu, the rest (Abläufe, zoom, downloads) into More.
      Reordering only, no new logic.
- [x] **P1 Launchpad.** One runtime projection of the pane's start page; the clients only render
      it.
  - Running servers: `devServerOriginsOfSession` from
    [browser-pane-dev-origins.ts](../../packages/runtime/src/tools/browser-pane/browser-pane-dev-origins.ts),
    alive per
    [listening-port-owner.ts](../../packages/runtime/src/tools/browser-pane/listening-port-owner.ts).
    That probe is synchronous and may take up to 1.5 s, so it runs when the pane opens or gains
    focus, never on each state push. Every listening port gets "Öffnen".
  - Project scripts: extend
    [project-tooling-probe.ts](../../packages/runtime/src/tools/project-tooling-probe.ts), which
    already detects the package manager (npm, pnpm, yarn); the row shows the command the project's
    own manager runs. A port is shown only when the script declares it (`-p 6006`) or once it
    listens. No default ports of particular tools.
  - ▶ starts the script through the same path as `shell_start` (sandbox, approvals) and as a task
    of this chat, so its port counts as a dev origin without asking.
  - Recent pages: one runtime-owned store per project on disk, fed by `browser-pane-visits.ts`,
    never written for incognito chats. The Canvas compare's
    `mokun.compareAddresses.<workspace>` list (Mac and Tauri) moves onto it, so there is one
    memory of visited addresses, not two.
- [x] **P4 DevTools drawer.** One read-only IPC method over `browser-pane-tab-logs.ts`; tabs
      Konsole and Netzwerk.
  - The drawer lies over the lower part of the page. The pane's size is the page's viewport
    (`BrowserPaneState.viewport`), so a drawer that took space would re-render the page,
    responsively and possibly in the middle of an agent action.
  - "An Chat" uses the same reference format as element and area, and fails closed:
    addresses go through `redactBrowserPaneUrl`, no headers, cookies or bodies are attached, and
    the chip is recorded as page content through the provenance plane
    ([untrusted-content-ledger.ts](../../packages/runtime/src/agent/provenance/untrusted-content-ledger.ts)),
    since console text is written by the page and may carry instructions.
- [x] **P2 Visible agent.** A new `agentIntent` in `BrowserPaneState`: the verb and the target
      rectangle, published when the target is resolved (`locateTarget`), before the action runs,
      without delaying it.
  - The rectangle is in viewport CSS px, the space frames and input already use (zoom and
    emulation included), not page coordinates. The clients map it with
    `BrowserPaneGeometry.imageRect` (`BrowserPaneInput.swift`).
  - It carries the sequence and `ageMs` the way `lastAction` does, so remote clients (Companion,
    attached Tauri) do not depend on their own clock. A frame that shows a scroll or a navigation
    after the intent drops it.
  - `lastAction` keeps the label. Cursor, frame and dock replace both the agent bar and the
    caption pill.
  - The dock says "Schritt x/y" only where the runtime knows the total (`browser-pane-batch.ts`,
    an Ablauf replay); otherwise it shows the current action's label.
- [x] **P3 Selbst steuern.** Not a run control: `run-controls.ts` steers what the model reads,
      it does not pause a run. The owner is
      [browser-pane-agent-guard.ts](../../packages/runtime/src/tools/browser-pane/browser-pane-agent-guard.ts),
      the one bound on every agent page call, which already lets a call go on a dialog, a timeout
      or an abort.
  - A pane state "user drives", set by the dock button or by the user's first click or key while
    the agent acts.
  - A fourth let-go reason `"user"`: an agent page call waits until "Weiter", bounded by a learned
    deadline ([learned-deadline.ts](../../packages/runtime/src/utils/learned-deadline.ts)). Other
    tools keep running.
  - After "Weiter" the call's answer tells the model that the user changed the page and that it
    should read it before acting. When the deadline runs out, the answer says the user is still
    driving.
  - Stop while the user drives ends the run as today.
- [x] **P6 Chat ↔ pane.** Fold browser calls into one step card in the presentation plane
      (`build-turn-collapse-summary.ts` already counts browser actions). `ChatLinkOpenPolicy`
      gets a decision that opens an `http(s)` link on one of this chat's dev origins in the pane
      (the origins come from P1's projection); other web links still go to the default browser.
      Tauri and the Companion read `revealSeq` like the Mac.
- [x] **P8 Server crash and before/after.** Tie a load error on a dev-server port
      (`browser-pane-load-errors.ts`) to its task: state, last log lines, restart. Before/after
      reuses the Canvas compare (`compareMockupWithApp`,
      [CanvasCompareModel.swift](../../packages/swift-gui/Mokun/ViewModels/CanvasCompareModel.swift))
      instead of a third compare view.
- [x] **P7 Abläufe ↔ Automationen.** Rename Workflows to "Abläufe" in every locale, with a glossary
      entry beside "automation" in [contracts/l10n-glossary/](../../contracts/l10n-glossary/).
      "Als Ablauf speichern" on the step card through `browser-pane-workflows.ts`; an automation
      can run an Ablauf as a step. One store, the workspace files the workflows already use.

## Implementation status

Built as planned, with these differences (the code is the source of truth):

- **P1:** ▶ starts a script without a permission dialog: the click is the user's own consent, and
  sandbox, package policies and the chat's task owner still apply. Recent pages live in
  `<configDir>/browser-recent-pages.json` per project root. The start page also shows for a blank
  new tab, and got a second design pass (hero with an address pill, server cards, a tile grid).
- **Favicons** (not a work package of their own): read through a page-side fetch so the network
  guard applies, raster `data:` URLs of at most 8 KB, SVG rasterized; on tabs, recent pages and
  servers.
- **P2:** Tauri uses its motion tokens (ring 260 ms, blink 900 ms, fade 180 ms) instead of the
  literal timings above.
- **P3:** `userDriving` stays until "Weiter" or Stop, also after a run ends.
- **P5:** the device menu shows only while a page is emulated; the Companion header was already
  slim (only the keyboard control moved).
- **P6:** the Companion does not open its browser sheet on `revealSeq` (a sheet popping up on a
  phone is intrusive); the step card covers it. On the Mac, the folded steps of a card are listed in
  its line, not expandable one by one.
- **P7:** the English term is "flow". An automation names its Ablauf in its definition
  (`workflow:`); its run prompt asks the model to replay it first through `run_workflow`, so
  approvals and grants are the chat's own. There is no model-free replay before the run.
- **P8:** only the active tab is captured as "before"; a change made only through the shell gets
  no "before".

Still open:

- The Chromium paths (favicon fetch and rasterizing, baseline capture, intent publication) are
  covered by unit tests with fakes only; the Chromium suites could not run in the build
  environment.
- Not planned yet: gap 9 (review mode with several pins), gap 10 (saying which scope tabs and
  sign-ins have) and gap 11 (exposing `browser-pane-snapshot.ts` to VoiceOver), which looks cheap
  because the tree already exists.
