# GUI Design Rules

Numbered rules for every Mokun client: Mac (`packages/swift-gui`), iOS Companion
(`packages/ios-gui`) and Tauri (`apps/tauri-gui`). UI changes cite rule ids in
the PR/commit body ("P4, T2"). Each rule names the owner that already implements
it, so new work extends that owner. Rules not met today are listed under
**Known violations**, with file refs. They are debt, not precedent.
The code wins over this page (AGENTS.md _The code is the source of truth_).

Who we design for: people doing real work with an agent on their own files,
often on a local model. Chat is the home surface. Everything else (rail, inspector,
canvas, settings) supports the conversation.

## Principles

- **P1 · Show state, don't explain the UI.** A surface reports what is true
  ("Stopped before finishing", "Needs approval", "Undone"). It does not describe
  itself. If a sentence explains the interface, delete it.
- **P2 · Title or description, rarely both.** A section's title carries the
  meaning. Put detail in `.help` / `title=` tooltips or an info button
  (`SettingsInfoButton`), not in a permanent subtitle.
- **P3 · Progressive disclosure.** The default view is the decision the user is
  here to make. Raw tool input/output, traces and diagnostics sit behind a
  collapsed row.
- **P4 · Presence with a lock beats absence.** If policy, mode or capability
  removes an action, keep the control, disable it and say why and who can change
  it. Good: `GitStripPolicy.swift` (the PR items stay, disabled with "This repository
  has no remote."), `ComposerStart.swift` (`disabledReason`). Hide a
  control only when the platform can never offer it.
- **P5 · Reuse before you build.** Mac chrome uses `App/MokunControls.swift`
  (`MokunToolbarButton`, `MokunToolbarMenu`, `MokunSegmentedControl`,
  `MokunIconTile`, `MokunEmptyState`), the button styles and the
  `MokunTheme` (`App/MokunTheme.swift`) / `MokunRadius` / `MokunType` (`App/MokunFonts.swift`) tokens. Tauri
  uses `src/ui/primitives/` and `src/ui/theme/tokens.ts`. Shared behavior and
  presentation go through the shared layers: `packages/MokunGUIKit` (Mac +
  Companion) and runtime presentation scalars (all clients). A second label
  table, button style or empty state is a defect.
- **P6 · The runtime decides, clients render.** Tool labels and icons
  (`agent/presentation/`), turn collapse summaries, run status
  (`sessionActivity`), companion mood, notification routing
  (`contracts/notification-levels.json`) are runtime- or contract-owned. A client
  never re-derives them from glyph strings or raw tool names.
- **P7 · Undo over confirm.** Confirm only actions that are destructive, external
  or not undoable (delete a chat, project, memory, MCP server or backup restore).
  Make everything else reversible in place, like the per-file Undo → "Undone" in
  `TurnFilesChangedCard` (Mac + Tauri).
- **P8 · Consent names action, data and risk.** A permission ask states what will
  run, on what, and what shell safety flagged, in one card. A flagged request
  loses "Always". Owner: `PermissionInlineBar` (Mac `Views/Chat/`, Tauri
  `features/interactions/`), driven by runtime `pendingPermission`
  (`shell-safety-policy.ts`). The description (`reason`) is the runtime's own
  reading of the call; a tool that declares `purpose`
  (`tools/definitions/tool-call-purpose.ts`, e.g. `browser`) adds the agent's stated reason
  below it, labelled "Agent:" — a claim, never in place of the facts.
- **P9 · Continuity over lifecycle.** The user's message, row or document stays
  on screen while work continues. Internal steps ("Preparing…", "Creating…") are
  not UI states. Add an intermediate state only when it needs a decision or a
  recovery. Product decision (2026-10-09): the generation indicator's playful
  status line (Mac `GenerationStatusPresentation.swift`, Tauri
  `domain/generation-status.ts`) is Mokun's voice while it works, not a
  lifecycle state, and stays.
- **P10 · Interrupt on evidence, not on activity.** OS notifications fire only for
  events at the user's chosen `notificationLevel`. `important` covers needs-you,
  failed and blocked runs. `all` adds completions. Nothing fires for the chat on
  screen while the app is frontmost.

## Structure

- **S1** Flat, not boxed. The sidebar and inspector sit flat on the window ground
  (no fill, hairline or shadow); the centre column is one sheet card
  (`shellFloatingCard(.sheet)` / `shellCardStyle`), and companion papers float
  beside it. No card inside a card. Group with whitespace and one hairline.
- **S2** A settings pane is a page: prose-face title and one-line description,
  then sections. A section is a sentence-case header above one rounded card;
  every child of the section is a row of that card — label and secondary
  description left, current value or control right — with hairlines between
  rows. A note joins the row above it; a section nested in another stands on
  its own (never a card in a card, S1); destructive actions sit in the pane's
  "Danger zone" card. Owners: Mac `Views/Settings/SettingsChrome.swift`
  (`SettingsPage`, `settingsSection`, `SettingsCard`, `SettingsRow`,
  `settingsDangerZone`), Tauri `ui/primitives/SettingsPaneCard.tsx` +
  `features/settings/settings-controls.tsx`. Panes write rows, never card
  chrome. Settings rows are searchable (Mac `SettingsSearchIndex.swift`, Tauri
  `settings-search-index.ts`). A new row is added to both.
- **S3** Layout has one resolver per client: Mac `MainShellLayout.swift`, Tauri
  `application/derived/shell-layout.ts`. Both assert `contracts/shell-layout.json`.
  Priority is chat > companion > navigation > inspector. No per-view width math.
  In the chat surface an open Canvas or browser retires the inspector, even a
  forced one; closing it brings the column back. The user has the last word: an
  inspector reopened beside the open companion stays until that companion
  closes, and only yields when chat + companion no longer fit. A column change
  lays the chat column out once at its final width — width-adaptive content
  (the composer's `ViewThatFits`) never animates through intermediate widths.
  The Code / Chat / Design mode switch is centered on the window title row, not
  on a column, so no open sidebar, inspector or companion moves it. Design is a
  client tab over the chat runtime (never a third runtime mode); an open design
  project asks the resolver for the widest companion, so its preview takes the
  space and the chat keeps its minimum width.
- **S4** Nothing auto-navigates, steals focus or opens a pane because a tool
  produced something. A result may _offer_ to open it (created-file cards,
  "Open in Canvas"). One sanctioned exception: the browser pane opens when the
  agent opens a page while no client shows it (runtime `browserPane.revealSeq`)
  — that page is the agent's live work the user watches, not a produced result.
  A reveal the user already saw never reopens a pane they closed. The browser
  pane also asks once, on its first start, whether to import sign-ins from the
  user's own browser (runtime `browserPane.cookieImport: "offer"`); "Not now"
  answers it for good and the pane's "…" menu keeps the import. A second
  exception: opening a design project in the Design tab shows its native design
  preview (Mac WKWebView, Tauri frame) in the browser companion slot — the
  preview is that tab's content, not a produced result, and never the browser
  pane, which stays the agent's — and closing the project closes it.
- **S5** One action, one home. Keyboard, palette and visible control call the
  same command. Show chords for frequent actions (Return Allow, A Always, Esc
  Deny on the permission bar).
- **S6** Inline widgets fit one scroll of the response, carry at most 2 primary
  actions and never repeat the assistant's text. Iteration moves to the canvas or
  inspector through an explicit button.
- **S7** The sidebar list has one calm hierarchy: tiers by tone and weight, not
  by size or colour. The open row is ink and semibold on a small raised card in
  the centre sheet's tone (hairline, raised shadow); navigation rows and
  project names are ink and regular; chat titles are inkSecondary; section
  titles inkMuted. Only two left edges exist (glyphs, chevrons, section titles
  and loose chat titles; then nav labels and chats inside a project), and a
  row's fill keeps its full width whatever its indent. A pinned project or chat
  sorts first and carries one quiet trailing pin, never a leading pin or a
  "Pinned" group. A project row never shows a bare count: attention is a dot,
  otherwise nothing. Chats form one run (pinned, then newest first) with no time
  groups; a row's tooltip and accessibility value carry its last-activity date.
  A section with nothing to list shows one quiet action row (plus on edge A,
  label on edge B, inkMuted: "New project" under "Projects", "New chat" in an
  unfolded project without chats) or disappears ("Chats" without loose chats) —
  never a title over nothing or a "No chats yet" sentence. The primary action is
  a row set apart by space, not a button. Owner: `SidebarMetrics` (Mac), the
  shared row components.
- **S8** A content panel (inspector, project home tab, library list) reads
  down one text ladder, `contracts/text-hierarchy.json`: title › section ›
  row › group › detail. No rung is larger, heavier or darker than the one
  above it, so a heading always outranks what it heads: a section title is
  never quieter than a sub-label or a row under it, and a group label
  ("Created") only sorts rows and ranks below them. Every section has the same
  shape: header (title, the count as a quiet value, the chevron trailing),
  flat on the ground, one hairline and the same air between sections — no
  per-section card, no glyph before the title. Rows of every list in a panel
  share one shape: neutral tile, title over one detail line, at most one quiet
  trailing tag. Owners: Mac `App/MokunPanelList.swift` (`MokunTier`,
  `MokunSectionHeader`, `MokunGroupLabel`, `MokunPanelStack` draws the
  hairlines, `MokunPanelSection`, `MokunListRow`), Tauri `hierarchyTiers` (`ui/theme/type-roles.ts`) and the
  panel primitives in `ui/primitives/`; `tokens.test.ts` pins both clients
  against the contract and checks the ladder. The sidebar keeps its own
  ladder (S7), a settings page its own (S2).
- **S9** A project's settings mark only what the project decides itself: the
  line "Only in this project" under the row, one button that gives the value
  back to the app, a dot on the section in the list. An inherited value
  carries no note. The runtime names the origin, the client never guesses it.
  Owners: Mac `Views/Settings/SettingsMarkedRow.swift`, Tauri
  `features/settings/SettingsMarkedRow.tsx` + `ui/primitives/DeviationDot.tsx`.

- **S10** A screen fits its window; scrolling is the exception and shows itself.
  First cut or merge rows until a setup step or dialog fits at its designed
  size in every language. What may still outgrow it (a catalog, a small
  screen) scrolls inside its own card, between a title and a last row that
  stay: the edge hiding content fades, the scroll bar is not hidden. "Show all"
  is that last row, right under the list it opens, and opening it moves
  nothing else. Owners: Mac `MokunScrollArea` / `.mokunScrollCue()` over the
  kit's `scrollEdgeFade`, Tauri `ui/primitives/ScrollArea.tsx` over
  `edge-fade.ts`.
- **S11** A title wraps, it never ends in "…" because its container is short.
  Only a name the user gave is capped, at two lines. Owner on the Mac:
  `mokunText` with a prose role.

## Copy

- **C1** Verb-first, outcome-specific labels ("Use Default"),
  not "OK" or "Submit".
- **C2** An action keeps its name through the flow: "Undo" → "Undone".
- **C3** Name what people control. Never show raw tool ids (`shell_task`), JSON or
  engine names. Use `formatToolLabel` / `StoreMessage.presentation`.
  One exception: Mokun's own engine names what it is built on, "powered by llama.cpp",
  once in the header of its page or card. Never in the composer or a model's name.
- **C4** Blocked is not an error. A harness soft-stop ("Stopped before
  finishing") uses neutral ink. Red is for failures (`MokunTheme.danger`,
  `statusColors`).
- **C5** Errors and empty states say what happened and the next step. No "Oops"
  and no blame.
- **C6** Sentence case. No ALL-CAPS eyebrows, no emoji as status, no "→" on
  buttons.
- **C7** Say it once. Every fact, label and action appears one time per screen.
  Before a UI change ships, read each new screen for these and remove the
  second mention (remove text, never add more to explain):
  - an empty value beside the control that sets it ("None" above "Choose…")
    — show only the control; show the value once it exists;
  - a heading that repeats the selected sidebar item, tab or card title above
    it;
  - a subtitle that restates its heading or the button beside it ("Pin to top
    / A pinned project stays at the top of the sidebar."); a subtitle stays
    only when it adds a fact the label and the control do not carry;
  - the same count, path, name or status twice (tab label and header, chip
    and text, status pill beside the switch that sets it);
  - two controls for one action in the same view;
  - a tooltip or accessibility label equal to the visible text next to it;
  - a row detail that is the confirmation dialog's message — the dialog
    keeps it;
  - zero counts on tabs and filter chips.

## Chat and turns

- **T1** A turn's steps read as one rail: leading glyph, sentence label, duration.
  Finished tool batches collapse to the runtime's summary
  (`build-turn-collapse-summary.ts`, joined with " · "; more than 3 parts show
  the first 2 + "+N more"). The answer stays visible.
- **T2** Failures stay inline with the fix (`GenerationNoticePresentation`,
  `Title: detail`). Raw provider bodies go under details. A step that did no
  visible work is not shown.
- **T3** The consent card is the focal element while a decision is pending. It
  sits in the composer, above the text field, and is never a modal (P8).
- **T4** The composer has one send/stop button. Model and mode are quiet pickers.
  Queued and steered items show as chips. Pasted text of any length stays in the
  text field; only pasted files and pictures become attachment chips.
- **T5** Live progress comes from `reportToolProgress` → `TurnStepSnapshot.activity`.
  Never synthesize progress text in a client.
- **T6** Rail motion keeps the reader's place and uses the `quick` / `standard`
  tokens only. A row appended to a live group fades in once with the contract's
  small rise (the `appear` pattern, no scale); V4 names the entrances allowed
  on rows. Rows of a group
  that opens, of a revealed fold or of a restored turn do not replay it. A
  group opens and folds by its height. A step that settles changes in place:
  its glyph, outcome and program cross-fade, the row is not removed and
  re-added. A clock or count changes its digits without moving its neighbours
  (tabular digits, a numeric content transition where the platform has one).
  The live thinking window grows by lines and scrolls its text; it never
  jumps. Reduce Motion turns movement, scale, the breath and the shimmer off;
  a plain fade stays.
- **T7** Body text (answers, lists, quotes, table cells, user messages, the
  composer) takes the surface's `ProseFace` (MokunGUIKit; Tauri
  `prose-face.ts`): Chat is read and keeps the serif, Code is scanned and sets
  it in the system sans two points under the chat size. Headings and titles
  stay serif on both surfaces; thinking and tool rows stay sans. No view picks
  serif or sans for body text on its own.

## Visual system

- **V1** Tokens only: Mac `MokunTheme` / `MokunRadius` / `MokunType`, Tauri
  `tokens.ts` (light/dark triples pinned against Swift by `tokens.test.ts`). No
  hex, `Color(red:)` or system semantic colors in views. The ratchets are
  `swift-client-boundary.inventory.test.ts` (system colors, `Color(red:)`, stock
  control styles, non-continuous radii; whole-file art exceptions listed there),
  `swift-mac-token.inventory.test.ts` (named radii, opacities, defaults keys),
  `swift-ui-literal.inventory.test.ts` (catalog-bound text) and Tauri
  "design-token hygiene".
- **V2** Radii come from the `MokunRadius` scale with `.continuous` corners.
  Nested shapes use concentric radii.
- **V3** Icons: SF Symbols (Mac/iOS) and Phosphor (Tauri) are generic glyphs.
  Sparkle and wand glyphs are a deliberate playful accent (product decision
  2026-10-09) — keep them to accents and badges, never as the only cue for
  a state.
- **V4** Motion is 120–200 ms ease, and its durations, curves and springs come
  from `contracts/motion.json`. Springs are only for direct manipulation and
  the two named moments `press` and `send`.
  Shell columns (sidebar, inspector, companion) share one motion (Mac
  `ShellMotion.columns`, Tauri `cx-fade-in`).
  Seven shared patterns carry them on all clients: press (shared controls
  scale down while held), appear (fade with a small rise), swap in place
  (cross-fade), slide (a line of text replaced in place: equal words stay,
  the changed part lifts out, the new part settles in), expand / collapse
  (height and opacity), send (the new user bubble settles in) and alive (the
  running indicator breathes). Slide is the one longer motion: a whole line
  swapped under 200 ms reads as a flicker, so its arrival waits for the old
  words to go and then takes 620 ms.
  Respect `accessibilityReduceMotion` / `prefers-reduced-motion`: no movement,
  scale or breath, a plain fade stays. Don't animate entrances on
  high-frequency surfaces (menus, chips, transcript rows); the exceptions are
  a row appended to a live rail (T6), a queued message and a file that lands
  in the inspector.
- **V5** Color marks the minority that needs attention. A normal state is
  neutral. The apricot accent is spent only on a surface's primary action, the
  "needs you" dot, links and the current plan step; selection, tags, pin glyphs,
  file-type badges and the queued-message clock are ink tones. A filled accent
  control is raised: one primary button style per client (`MokunAccentFill`,
  `accentSurface` / `<Button variant="primary">`), never a flat apricot slab.
  Flat solid apricot is for marks that show a state (switch on, checkbox,
  number badge, dot, progress); secondary actions beside the primary take the
  secondary style. Tauri: `tokens.test.ts` fails on a solid accent face of a
  `<button>`.

## Accessibility (Mac)

- **A1** A click target that is not a `Button` is `mokunTapAction` (button
  trait, default action, Return / Space focus stop with the shared focus ring);
  a backdrop is `mokunDismissScrim` (hidden, Esc closes). Raw single-click
  `onTapGesture` is banned.
- **A2** A symbol is hidden (`accessibilityHidden`), carries a status label
  (`mokunStatus`) or sits in a control with its own `accessibilityLabel`.
  Keycaps are hidden; the action is described once by the control's title.
- **A3** State is never colour alone: a glyph or text says it, and a dot
  becomes a glyph under Differentiate Without Colour (`MokunStatusDot`).
- **A4** Chrome text goes through `MokunType.chrome` / `mono` and grows with
  the chat text size from 19 pt on (`MokunTextScale`, up to 1.2x, never below
  the token — up to 18 pt a larger chat size is a reading preference for prose);
  `MokunType.glyph` is the only fixed-size font. No raw `.system(size:)`.
- **A5** A prompt that appears on its own (permission request) is announced to
  VoiceOver and ignores its bare-key shortcuts for `MokunKeyArming.delay`, so a
  Return pressed for something else never answers it. Its buttons work at once.
- **A6** Token contrast is pinned by "keeps Mac token colors above WCAG
  contrast": text tokens 4.5:1 on every surface, accent 3:1 as glyph or line.
  `accent` is the logo's apricot-orange; it is not body text (a text-safe
  accent would be brown).

### VoiceOver pass (manual; needs a person with VoiceOver on)

Turn VoiceOver on (Cmd+F5) and Full Keyboard Access on (System Settings >
Keyboard), then walk this list on the installed app:

1. Sidebar: each chat reads title, date and state (generating, needs approval,
   failed); Pinned is spoken; the search clear button reads "Clear search".
2. Composer: Tab reaches the field, attach, approval, model and Send / Stop,
   each with a label; the focus ring is visible on every stop.
3. Permission request: VoiceOver speaks the title and what runs without moving
   focus. Press Return right as the request appears: nothing is approved for
   about 400 ms; the Allow / Deny buttons work at once; "esc", the return and
   "A" keycaps are not read.
4. Tool rail and todo list: each row says Done / Failed / In progress / Waiting
   / Stopped; failed and partial rows are not told by colour alone (switch on
   Differentiate Without Colour and check the dots become glyphs).
5. Clickable cards and rows (skills, global search results, Files Changed, map
   places): VoiceOver says "button" and activates them; Tab + Return / Space
   works on rows that take focus.
6. Git strip: the PR chip reads number and title, with the check result as its
   value.
7. Esc closes the global search, the Quick Open palette, the lightbox and every
   sheet; Escape in a permission request denies it.
8. Raise the text size (Cmd+plus to 18+): sidebar, settings and composer chrome
   grow; nothing is clipped at the largest size.
9. Reduce Motion on: no pulsing symbols, shimmer or entrance animations.

## Known violations (debt, with refs)

| Rule | Where                                                                                                                                             | What                                                                              |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| S4   | `swift-gui/Mokun/Views/Inspector/RightInspectorView.swift` `autoPinNewHtmlArtifacts`                                                              | A chat turn that creates HTML opens the Canvas unasked.                           |
| S4   | `swift-gui/Mokun/Views/ContentView+McpTrust.swift` `refreshMcpProjectTrust` (`autoPresent: true`)                                                 | Auto-presents the MCP trust sheet. Tauri is banner-first (`use-pending-mcp.ts`).  |
| C3   | `swift-gui/Mokun/App/MokunUserNotification.swift` (focused permission body), Tauri `domain/attention-notifications.ts`                            | The notification body is the raw `toolName`.                                      |
| C3   | `runtime/src/agent/presentation/permission-card.ts` `toolLabelPhrase`                                                                             | Permission subtitle and preview fall back to the tool name.                       |
| C3   | Tauri `features/chat/turn-group-header.ts` `groupHeaderLabel`                                                                                     | Falls back to "`N` steps", an internal count.                                     |
| P7   | Mac `ChatOverviewPanel.swift`, Tauri `ChatOverviewDetail.tsx` (`RemoveLibraryDialog`); Mac `ProjectHooksPage.swift`, Tauri `ProjectHooksPage.tsx` | Confirms on reversible actions (library remove, hook revoke).                     |
| P2   | Mac `Views/Settings/*.swift` (non-lead `settingsSection`s), Tauri `settings-schema.ts` cards                                                      | A section header still carries a permanent subtitle line under it.                |
| P4   | Tauri `features/settings/settings-categories.ts` `availableSettingsCategories`                                                                    | Drops the Voice pane when unavailable, which hides the disabled-with-reason rows. |

Retiring a row is a normal PR. Cite the rule id and delete the row.
