# Swift–Tauri Visual Parity Findings

Status: baseline and representative captures exist; parity is not accepted

Last verified: 2026-09-28

This file records observations from the current image set. It is not the task
backlog; implementation items live in
[`Tauri Completion Tracker`](../../TAURI_COMPLETION_TRACKER.md).

## 1. Evidence inventory

- Swift reference commit: `d28dd903a10284b3c624a8f75dafe033f84aa936`
- Reference viewport in the manifest: 1920×1003 at scale 1
- Swift reference images: 58 PNGs
- Tauri images: 50 PNGs
- Themes represented: light and dark, but not for every surface/state
- Manifest status: `baselines-captured`
- Full-frame diagnostic: implemented; all 23 available pairs are `CLOSE`
  (8 below MAE 2), and 1 Tauri state is explicitly `UNPAIRED`
- Reference caveats found 2026-09-28: Swift 16–30 and 44/45 are all Models
  frames (other panes follow Swift source); `46-dark-settings` is a light
  Appearance frame; `35-projects-detail` equals 34; `08-bottom-terminal` has the
  terminal closed; `39-slash-menu` does not show the palette; `41` cannot show
  the macOS context menu itself. Re-capture these on the Swift side before
  treating the corresponding Tauri states as pixel-accepted.
- Accepted icon/platform mask matrix: not implemented
- Packaged Windows WebView2 captures: not recorded
- Packaged Linux WebKitGTK captures: not recorded

`diff-pixels.mjs` compares every RGB pixel, rejects dimension drift, writes
per-screen heatmaps plus `diff/diff-report.json`, and returns non-zero while
paired screens remain outside its provisional threshold.
`visual-parity.e2e.ts` still captures only. Neither path is target-native or a
reviewed release acceptance matrix yet.

## 2. Updated surface findings

Earlier notes described Overview, Media, Run log, empty states and the mode
switcher as wholly missing. Those React surfaces now exist. Their correct status
is **implemented but not parity-accepted**.

| Area                      | Present in Tauri | Current visual/interaction gap                                                                                                                                                                                                     |
| ------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Welcome                   | Yes              | Browser pair is close at MAE 2.39 / 3.87% changed; packaged Code/Chat/Resume/Recent flows remain unproved                                                                                                                          |
| Code/chat shell           | Yes              | Split dimensions, title-bar geometry, compact behavior and mode-switch polish need measured comparison                                                                                                                             |
| Sidebar/session rows      | Yes              | Resting utility selection now matches; metadata density, hover actions, context menu and generating indicator need full state captures                                                                                             |
| Titlebar/window chrome    | Yes              | Swift-equivalent empty center region is aligned; packaged window buttons and platform DPI behavior not accepted                                                                                                                    |
| Switcher popovers         | Yes              | Code-surface popover matches Swift `CodeWorkspaceSwitcherPopover` (recents, copy/reveal/stop, Recent label, AGENTS.md instruction chip via native probe). Re-capture for MATCH pending.                                            |
| Chat/code empty states    | Yes              | Code hero/composer bounds match at 1920×1003; chat/theme/interaction pairs remain                                                                                                                                                  |
| Transcript                | Yes              | Serif metrics, wrapping, footer actions/duration, hover chrome and long-thread states differ or remain unverified                                                                                                                  |
| Composer                  | Yes              | Toolbar density, rotating placeholder, selector pills, thinking/goal/activity controls and focus behavior need exact parity                                                                                                        |
| Overview/Media/Run log    | Yes              | Code tab set is aligned; data completeness and state transitions are not accepted                                                                                                                                                  |
| Files/Artifacts/Terminal  | Yes              | Terminal now occupies the bottom region; complex diff, preview and PTY parity remain open                                                                                                                                          |
| Providers                 | Yes              | Card/settings geometry and states need diff acceptance; custom-slot credential behavior is functionally broken                                                                                                                     |
| MCP/Memory/Skills/DocSync | Yes              | Primary screens exist; dense/loading/error/popover states lack complete capture pairs                                                                                                                                              |
| Projects                  | Yes              | Full frame is close at MAE 5.56 / 8.68% changed with a state-identical fixture, selected utility shelf, deterministic checkbox chrome and the Swift Media browser replica; grants, native proof and interaction states remain open |
| Settings                  | Broadly yes      | All categories need paired Swift/Tauri light/dark and responsive captures; Swift 16/17 references are pixel-identical so the Agent pane has no valid reference (content follows `SettingsView+Agent.swift` from source)            |

The Settings category registry now de-duplicates appended schema categories by
id while preserving the hand-ordered Swift positions. This removed the duplicate
Web Search/Integrations rows and React key warnings. Models full-frame pairs
remain `CLOSE` at MAE 4.47. Appearance is **unpaired**: Swift captures
`16`/`17`/`18` are byte-identical Models frames, so there is no valid Appearance
pixel baseline until a fresh Swift capture.

### 2026-09-28 parity pass

Rebuilt from Swift source metrics, then iterated capture → diff:

- **Composer:** Swift card/toolbar geometry in both modes, serif top-left
  rotating placeholder (was centered), code mode keeps Think/flag/skills/MCP,
  visible send well, Swift popovers (skills, MCP, tools, model, think, agent
  mode) and the command palette.
- **Transcript:** Swift prose metrics at the chat font size (markdown ignored
  the setting before), headings/lists/tables/code blocks, footer order,
  document chips, inline citation chips, turn-step rows, Swift jump pill,
  find bar, resizable bottom terminal drawer. Web-tool citations are now
  harvested onto the answer (they never showed before) and numbered from 1.
- **Settings:** Swift 15-category nav with icons and 33px pitch; no native
  `<select>`/number inputs; shared Swift row controls; Voice hidden where no
  speech capability exists; Keyboard shows Ctrl-style shortcuts off macOS.
- **Shell:** titlebar inspector toggle + collapsed layout, Windows caption
  buttons / GNOME round buttons, in-window app menu (one titlebar
  menu button on Windows and Linux) with Swift File/Edit/View/Chat/Help commands, Swift session
  context menu + delete alert, switcher popover, welcome and projects fixes.
- **Inspector/utility views:** Swift Explorer (Files) + git-only Changes tab,
  Explorer context menu, platform reveal label, tab strip, Overview, terminal
  drawer, Providers/MCP/Memory/Skills/DocSync spacing and switches.
- **Theme/state plane:** token audit vs `MokunTheme` (light/dark pinned in
  tests), document-level theme vars (welcome/menus/body were missing them),
  Swift button pressed/disabled opacities, keyboard-only focus rings,
  themed selection, overlay-style scrollbars that WebView2 actually honours,
  reduced-motion and forced-colors support.

## 3. Highest-value visual gaps

### Shell and spacing

- Match Swift sidebar, content and inspector widths plus splitter limits.
- Match switcher card, Recent header, session row height, metadata baseline and
  utility shelf placement.
- Verify the empty 42px center title/drag region and frameless window-control hit
  regions on packaged macOS, Windows and Linux builds. The Swift-foreign
  reading strip and its four action controls have been removed.
- Verify the same information hierarchy at narrow and minimum window sizes.

### Typography

- Use the pinned bundled stacks with explicit family order, weight and line
  height: Geist Sans 1.7.2 for SF-style chrome and TeX Gyre Pagella for
  Palatino-style prose on macOS, Windows and Linux.
- Match Swift transcript serif rendering, heading scale, list markers, code and
  metadata text.
- Record platform font resolution and prevent fallback substitution from
  changing wrapping or control height.
- Capture 11–20 pt chat font settings where Swift supports them.

### Composer

- The former 364px empty-only composer expansion is removed. The 1920×1003
  `chat-empty` card is now the same approximately 108px bottom composer as the
  Swift reference; the pair improved to MAE 2.42 / 5.05% changed.
- Match rotating prompt copy and timing.
- Match attachment, folder, chat tools, skills and MCP affordance layout.
  **2026-09-15:** Composer send now forwards session tool/MCP pins; tool picker
  shows Swift-style group subtitles; auto-enabled groups/MCP from snapshot;
  MCP rows show Connected/tool-count status. Re-capture still required.
- Match model selector, thinking, until-done, activity and round send/cancel controls.
- Capture empty, typed, multi-line, attached, generating, queued, error, focused,
  hover and disabled states.

### Transcript and turn presentation

- Match streaming reveal and completed-answer transition.
  **2026-09-15:** `StreamingAnswer` + `streaming-markdown-reveal` port (trailing
  table/fence/math/image hide + smooth/instant pacing) renders through
  `MarkdownRenderer`; re-capture still required for MATCH.
- Match thinking/tool-step rail, collapsed state and Files Changed presentation.
  **2026-09-15:** Thought chrome + muted rail verbs + HTML fence preview + Mermaid
  title chrome landed; re-capture still required for MATCH.
- Match regenerate/copy/read-aloud capability treatment, timestamp and generation duration.
  **2026-09-15:** Icon-only assistant footer + `HH:mm · duration` timestamp; older
  turns fork instead of regenerate. Read-aloud enabled on macOS (speech synthesis);
  Linux/Windows stay capability-gated. Appearance reveal mode + font size now
  drive the live transcript via `chat-appearance-prefs`.
- Match citations, tables, code, math, Mermaid and structured inline widgets.
  **2026-09-15:** HTML fences gain Preview/Code; Mermaid shows titled chrome; math/mermaid already execute.
- Verify scroll pin, jump-to-latest and in-thread search behavior.

### Supporting surfaces

- **2026-09-15 MCP:** parity fixture ships connector `iconSvg` brand marks +
  6-enabled/8-total servers; CSS grid packs 4 columns via `minmax(280px, 1fr)`;
  bounded server list keeps catalog Y-aligned. Capture improved to `CLOSE`
  (~MAE 5.75): ~69px rows / centers at Swift y340, small switches (~26×16),
  denser brand tiles. Bottom OS-dock noise still dominates residual — not MATCH.
- **2026-09-15 Skills:** Agent Mode picker (`setMode`), Swift install-scope
  labels/hints + folder/accent menu chrome, download/tray glyphs, denser
  disabled-skill fixture. Capture stays `CLOSE` (~MAE 6.44); MATCH still open.

- Capture every provider/MCP/memory/skill/DocSync/project state, including
  loading, offline, empty and failure.
- Add strict icon/platform masks and paired interaction captures before treating
  the close full-frame Projects score as acceptance evidence.
- Capture the linked/unlinked project-memory states as a dedicated paired Swift/
  Tauri interaction fixture; the current browser probe verifies layout and state,
  not full-frame acceptance.
- Capture every settings category at identical navigation selection and scroll position.
- Capture inspector tabs per code/chat surface and all preview/editor/terminal states.
- Include dialogs, popovers, context menus, toasts and keyboard focus.

### Dark theme

The captured Swift dark palette is warm rather than neutral black. Current pinned
references include approximately:

- window background `#191311`;
- sidebar background `#120E0C`;
- sidebar shelf `#0E0B0A`;
- panel background `#231A16`;
- accent `#E29252`.

These are baseline values, not permission to skip region comparison. Opacity,
border blending, text tone and elevation must also match.

## 4. Acceptance protocol

For every surface/state pair:

1. Render from identical deterministic fixture data.
2. Record Swift commit, Tauri commit, OS, webview, viewport, scale, theme, locale,
   timezone, font hashes and animation clock.
3. Normalize to CSS-pixel geometry.
4. Compare component bounds with a one-pixel target.
5. Run pixel comparison with only icon-glyph and named platform masks.
6. Retain source, result and diff images plus threshold and approval.
7. Fail CI on missing pairs, changed masks or unapproved regions.

The following are not sufficient:

- visual inspection of a single screenshot;
- a capture-only test;
- a global similarity percentage hiding a local structural error;
- broad masks around controls because their icons differ;
- browser-only rendering when the shipping target uses WebView2 or WebKitGTK.

## 5. Exception ledger

Approved blanket exception:

- icon glyph artwork may use the Tauri icon set. Icon container geometry, size,
  tint, alignment and interaction states remain inside the parity requirement.

Current named platform exceptions:

- macOS vibrancy may be replaced by measured solid fills;
- macOS rubber-band scrolling is not required;
- native antialiasing and window shadow may use narrow platform-specific tolerances.

Any additional exception needs an owner, reason, affected region, target OS and
reviewed screenshot. Capability gaps such as updater, dictation, or terminal
behavior belong in the implementation tracker, not this visual ledger.
PDF export is implemented (File → Export as PDF… / native `save_pdf_file`);
visual print fidelity vs Swift WKWebView→PDF remains a soak note, not a
capability hole.

## 6. Next visual milestone

Complete deterministic fixture parity first (notably provider, MCP, memory,
skills and settings data), then pair transcript and interaction states. Run the
matrix on one deterministic Linux target and Windows before expanding scale
factors and responsive sizes. Only a fully stored and reviewed diff run may
change the manifest from `baselines-captured` to `parity-accepted`.
