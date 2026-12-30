# Mokun Tauri GUI — Contracts

Status: normative architecture with explicit conformance gaps

These contracts describe the required end state. They are not a claim that the
current implementation conforms. Current violations and implementation work are
tracked in `apps/tauri-gui/TAURI_COMPLETION_TRACKER.md`.
Implemented owners are listed in [`PROJECT_MAP.md`](PROJECT_MAP.md). Root
[`AGENTS.md`](../../AGENTS.md) remains authoritative.

## 1. Authority and ownership

The Tauri client reuses the existing backend. It must not create a second agent,
policy, protocol, presentation, persistence or sandbox plane.

| Concern                                                | Canonical owner                                                          |
| ------------------------------------------------------ | ------------------------------------------------------------------------ |
| Request methods and result types                       | `packages/runtime/src/ipc/protocol.ts`                                   |
| Parameter validation and method risk                   | `packages/runtime/src/ipc/parameter-validation.ts`, `method-risk-map.ts` |
| Action dispatch                                        | `packages/runtime/src/ipc/action-router.ts` and existing processors      |
| Snapshot and patch state                               | `packages/runtime/src/ipc/state-broadcaster.ts`                          |
| Message/live-turn deltas                               | existing `messages-delta.ts`, `live-turn-delta.ts` owners                |
| Transcript projection and hydration                    | existing IPC fidelity/viewport owners                                    |
| Labels, icons, citations and turn presentation         | `packages/runtime/src/agent/presentation/`, `agent/formatters/`          |
| Sessions, projects, settings and product persistence   | existing runtime/core/CLI owners                                         |
| Workspace authorization and checkpoints                | existing runtime workspace owners                                        |
| Untrusted execution confinement                        | `packages/runtime/src/tools/shell-sandbox/`                              |
| Native process, window, keyring and transport adapters | `apps/tauri-gui/src-tauri/`                                              |
| React projection and interaction state                 | `apps/tauri-gui/src/application/`                                        |

`AgentState` is an internal runtime type, not the wire snapshot. The client must
consume the browser-safe canonical exports from `packages/runtime/src/ipc/browser.ts`;
the Tauri app must not maintain a local protocol mirror.
Apply `messagesDelta` and `liveTurnDelta` with `applyMessagesDelta` /
`applyLiveTurnDelta` from `@mokun/runtime/ipc/browser`; the renderer validates
the wire shape and keeps no merge of its own.

## 2. Runtime process contract

Rust owns a single runtime lifecycle per app/workspace connection:

- resolve and validate the staged manifest before spawn;
- start only the approved bundled executable with fixed startup arguments;
- parse exactly one bounded JSON ready line;
- validate target, build hash and protocol compatibility (the protocol version
  is that of `contracts/companion-protocol-version.json`);
- keep port and `X-Mokun-Token` out of frontend state, URLs and logs;
- distinguish `owned` from `attached` runtime instances;
- never spawn a duplicate backend on window reload;
- stop owned descendants on app exit, update, timeout or crash;
- never stop a runtime owned by another client;
- report structured startup and exit failures to the UI.

One runtime serves a folder and mode. A refused start joins the incumbent
(`runtime_attach.rs`): lease by identity, `/health`, same protocol version
and sandbox floor `require`, else the connect fails with a code at the start of
the message (`runtime_protocol_mismatch`, `runtime_sandbox_floor`,
`runtime_unreachable`; the web side decides by that prefix alone,
`domain/runtime-failure.ts`). Provider keys are handed over as a `patchSettings` of the secrets a runtime
lacks; one the shell started also gets `hostKeys`, which releases its submit
gate. A later key edit sends the keys this app just changed (and `null` for a
removed one), never one the runtime holds otherwise. A runtime without the
method gets the whole `updateSettings`. A request refused as `runtime_ending`
goes once more over the client's reconnect. A kept-alive runtime that was joined
may end on its own; the watcher sees the closed port and the re-sync starts an
owned one. An attached runtime is never signalled. Stopping a
spawned desktop runtime closes the shell's socket, asks `releaseRuntime` and
terminates only when the answer is not `kept`; the companion is always
terminated. On Windows a kept runtime's job loses kill-on-close before its
handle closes; an app that dies without quitting still takes its job along.

Whether stopping a runtime would lose work is the runtime's answer at
`GET /api/activity` (`runtime_busy.rs`): the pool and the stop ask it, and no
answer counts as busy. A runtime without the route is judged by the chat rows of
`/api/state`.

The shell names no view (`x-mokun-view`), so it shares the runtime's default
view; a client that names one gets its own shown chat and state stream.

Current conformance: spawn, attach, release, ready-line parsing, manifest
verification and process cleanup adapters exist. Complete crash recovery and
packaged Windows/Linux lifecycle evidence remain open.

## 3. Native transport contract

Rust owns authenticated HTTP and WebSocket transport. The renderer may not
choose runtime origin, port, token, headers, executable or environment.

Public frontend shape:

```text
RuntimeClient.connect(workspaceRoot, surfaceMode, onEvent)
  -> RuntimeConnectionInfo

RuntimeClient.execute(method, params, options?)
  -> canonical IpcMethodMap result

RuntimeClient.disconnect()

RuntimeConnectionInfo
  connectionId
  runtimeInstanceId
  buildHash
  protocolVersion
  ownership: owned | attached

RuntimeStreamEvent
  connectionId          // created by native connection owner
  deliveryIndex         // monotonic within that native connection
  event                 // validated canonical wire event
```

Connection identity and delivery index are immutable native facts. Frontend
adapters must forward them unchanged and must never synthesize them from mutable
current state.

Request IDs correlate request and response; they are not mutation-deduplication
keys. A timed-out mutation is not automatically replayed.

Session envelope (Parallel Sessions L12): one runtime hosts several live chats
and streams the focused one. `RuntimeClient.execute(method, params,
{ sessionId })` takes the displayed (= focused) chat, and the one builder
`src/infrastructure/runtime/ipc-action-request.ts` puts it in the envelope
`sessionId` for exactly the methods in `contracts/ipc-session-scoped-methods.json`
(`ipc-action-request.test.ts` asserts the mirror) and for no other method. Rust
forwards the envelope verbatim (`IpcRequest.session_id`); grant commands that
build a session-scoped action natively (`attach`, `setChatWorkingFolder`) take
the id from `ChatStore.sessionScopeFor`.

Current implementation: `tauri-transport.ts` forwards native identity unchanged.
`runtime-client.ts` rejects foreign callbacks, buffers the attach race, and
waits for the validated first `state` frame before exposing `ready`.

## 4. Ordered state and reconnect contract

The WebSocket's initial `state` event is the synchronization barrier:

1. Establish the native connection identity.
2. Buffer or hold delivery until the frontend adopts that identity.
3. Validate and apply exactly one initial state snapshot.
4. Apply subsequent patches and append deltas serially.
5. Reject stale connection callbacks and stale in-flight read results.

Never race a separate HTTP snapshot against an active patch stream.
`deliveryIndex` detects native bridge loss. Upstream order is the runtime's: a
socket gets every `statePatch` of its baseline in order, or, after skipping
while congested, a full `state` (`ipc/state-frame-backpressure.ts`). Frames also
name their baseline (`rev` / `baseRev` / `sessionId`, `ipc/state-patch.ts`);
this client forwards only `data` and relies on that order, while the clients
that mix in HTTP snapshots (Mac, Companion) gate on the revision
(`StateStreamRevision`).

The following invalidate the stream and require a new snapshot:

- patch or append delta before initial state;
- connection-ID mismatch;
- delivery-index gap or duplicate outside the accepted replay contract;
- malformed required state;
- native queue overflow;
- WebSocket close/error;
- runtime instance change;
- incompatible protocol/build identity.

Reconnect uses one bounded lifecycle with cancellation and backoff. There must
not be independent Rust, transport-client and React reconnect loops.

Current implementation: native close/decode/runtime-exit/queue-loss signals feed
the single `RuntimeClient` lifecycle, which uses the existing
`runtime-connection-store.ts` transitions for bounded reconnect and cancellation.
Packaged Windows/Linux reconnect evidence and native toolchain execution remain
open release gates.

## 5. Frontend store contract

Application stores own disjoint projections:

- chat store: canonical focused-chat wire state, the runtime `sessionActivity`
  map (every live chat's status), transcript details and chat actions;
- session store: session/project catalog, focused-chat selection and search;
- settings store: non-secret forms, models and catalog data;
- shell store: view, theme, inspector/sidebar modes, dragged column widths and
  the chat companion (Canvas / editor) state;
- inspector store: selected panel/artifact/file, unread baseline and unsaved drafts;
- interaction store: pending permission, user-input and MCP-trust prompts;
- attachment/workspace stores: draft-local state and selected workspace identity.

Rules:

- selecting a chat is focus (`switchSession`), never refused and never a
  cancel; a running chat keeps running in the background. There is no
  read-only browse overlay. Sidebar status comes only from `sessionActivity`
  (absent = idle, not loaded) and is rendered as-is;
- the Chat tab lists `listSessions({ scope: "all" })` (every chat project's rows with
  `projectId`) and groups them client-side; Code and the Design tab keep the param-less
  call. The two catalogs are separate caches, so a refresh of one never replaces the
  other. New chats of the Chat tab start in the shared space (`default-chat`) unless a
  project row names its project, and the active chat project follows the open chat;
- the chat list keeps the runtime's order (`contracts/session-list-order.json`);
  only a provisional or just-filed row is placed locally until the next listing;
- the folded row of an automation's runs shows one status by the rank of
  `contracts/automation-fold-rank.json` (`automation-fold.test.ts`, shared with the Mac);
- a runtime the person put to sleep is `asleep`, not a failure: "Start" (the same
  retry) wakes it. A folder that cannot be connected shows its error alone, never
  the transcript read from another folder;
- closed sets the runtime sends are worded from the shared tables: composer
  command icon keys (`contracts/composer-command-icons.json`), context popover
  kinds and item keys (`contracts/context-breakdown.json`);
- absence means unchanged; explicit null means clear where defined by the wire;
- optimistic state must reconcile with the canonical backend response;
- stale async work is scoped to connection, runtime, session and request identity;
- product state is not persisted in browser local storage when runtime/core owns it;
- credentials never enter local storage or a general settings snapshot;
- canonical presentation fields are rendered before any legacy fallback parser;
- a failure notice (`noticeKind` `run_failed`, `start_failed`, `compaction_failed`,
  `mcp_prompt_failed`) is shown from its `noticeArgs`: `title`, `summary` (may be
  absent) and `icon` (`alert` | `offline` | `unloaded`), all in the connection's UI
  language, plus the optional `remedy` of `run_failed`. A client neither splits,
  classifies nor rewords `text`; a row without `title` shows `text` as it is.

### Shell layout (columns, companion, inspector tabs, composer)

`application/derived/shell-layout.ts` (`resolveShellLayout`) is the only
layout owner; `contracts/shell-layout.json` pins its metrics and width → layout
table for both clients (Swift `MainShellLayout` asserts the same file). The
shell feeds it through `shellLayoutInput` only; views read the resolved
`ShellLayout` and never re-derive widths, breakpoints or column visibility
(no layout numbers in `ui/theme/tokens.ts`).

- Columns: persisted `mokun.sidebarMode` (auto | hidden), `mokun.inspectorMode`,
  `mokun.sidebarWidth`, `mokun.inspectorWidth`. The leading titlebar button
  toggles the sidebar mode when the window can host the column, else opens the
  compact popover; Toggle Sidebar is ⌃⌘S (Ctrl+B off macOS).
- Companion: Canvas (both surfaces) or the workspace editor (code surface)
  beside the chat. In the code surface the Canvas is the one design viewer for
  an HTML page of the workspace (explorer menu "Open in Canvas", or an answer's
  link to a `.mokun/mockups/…html` page — `routeFileLink`, `isCodeMockupPage` —
  pinned by absolute path, served as `@fs/<path>`; the `mokun-design:` scheme
  stages that one hidden subtree and no other dot segment, and a page reaches
  its own folder only): it stands in front of the editor,
  which keeps its tabs underneath, and opening a file takes the slot back. A
  code page has no chat artifact units, so it offers no export; its live draft
  (`.mokun/mockups/…`) is matched to the pinned page by path suffix
  (`draftIsPage`), since the client does not know a bound worktree's root.
  Widths persisted per kind (`mokun.canvasSplitWidth`,
  `mokun.editorSplitWidth`). A window too narrow to split shows one pane with a
  titlebar Chat | Canvas (Editor) switch; the hidden pane stays mounted. Opening
  a companion always brings it to the front. Canvas Expand exists only while a
  split is possible; Escape leaves Expand, then closes.
  The Design tab's slot is derived (`shellCompanion`): the open project's
  preview is its floor, an opened Canvas stands in front of it and closing the
  Canvas returns to the preview; the preview ends only with the project or the
  tab, and the tab has no browser toggle.
- Resize: one `ResizeHandle` (8 px hit strip, 1 px accent line on
  hover/focus/drag, arrow keys, double-click resets) on the sidebar trailing
  edge, inspector leading edge and companion leading edge. A drag rewrites one
  CSS variable per column (`--cx-sidebar-w` / `--cx-inspector-w` /
  `--cx-companion-w`, once per animation frame) and writes React state and
  persistence on release only; Escape restores the start width.
- Inspector tabs: code = Files · [Changes] · Run log; chat = Overview
  (one merged created · uploaded · skills browser) · [Folder — the attached
  working folder in the explorer, `root: "working-folder"`; a file the Canvas
  can render opens there on a click, any other on Enter / double-click with the
  system app] · [Run log].
  Overview is the default (code resolves to Files); the tab persists as
  `mokun.inspectorTab`. The session overview is not a tab — it is the
  composer's Session popover behind the context ring.
- Composer: three zones in one card under an optional dock. The bar is one
  row at every width: "+" (attach · work in folder · skills · MCP · `/` · `#`)
  and the approval-mode chip on the left; one Model · Thinking popover, the
  context ring, dictation and send on the right. Narrower cards shorten labels
  through container queries on the composer (mode label
  below 560, chip labels below 420) and never move a control. What goes with
  the message — working folder, skills, MCP, attachments, the slash command —
  is a chip in the context strip. Permission, ask-user, the follow-up queue,
  an offline notice and composer errors share the dock (`composer-dock.ts`:
  most urgent open, the rest tabs; capped at 40 % of the window). No
  tool-catalog hint, /goal flag, serving-class control or terminal button
  (serving class lives in provider settings, the terminal toggle in the
  titlebar).

### Terminal tabs

A tab belongs to one code project and its shell to that project's runtime, which
is not necessarily the one the window is connected to. `TerminalTabStore` holds
tabs and screens outside the views (project and mode switches keep them);
closing a tab or quitting ends the shell. The five `*InspectorShellTask`
methods of a tab go through the native `terminal_action` command
(`terminal_runtimes.rs`), addressed by workspace for a new shell and by the
answered runtime handle afterwards; it forwards no other method and hands out no
port or token.

Only a shell the user has typed or pasted into holds its runtime: the pool
neither evicts nor sleeps that one. Typing is read at the keyboard, paste and
composition events, never from `onData`, which also carries the terminal's own
answers. An untouched tab is removed when its runtime goes (an eviction, a
shutdown); a typed-into tab stays and shows as ended.

### Workspace files (explorer, editor, Quick Open)

The inspector Files explorer is the single file tree; the editor (the
code-surface companion beside the chat) owns tabs, not a tree. Both consume runtime IPC through one decoder
(`src/app/workspace-file-io.ts`) and never touch the file system directly:

- `listWorkspaceFiles` (explorer, depth 1 per folder, `.git` never listed),
  `readWorkspaceFile` (editor text up to the runtime 4 MB `maxBytes` cap;
  `encoding: "base64"` for image previews), `writeWorkspaceFile` (checkpointed
  save with `expectedModifiedAtMs`; a conflict is resolved by the user as
  Reload or Overwrite, never silently);
- `searchWorkspaceFiles` is the only fuzzy ranking (explorer filter and Quick
  Open); clients render the returned `positions` and do not re-rank;
- `workspaceFileOperation` (`createFile`, `createFolder`, `rename` incl. moves,
  `duplicate`, `delete`) is checkpointed; Undo is `revertCheckpointFile` with
  the returned `runId` and resulting `path`. Delete always asks first;
- the file calls above take an optional `root` (`workspace` by default,
  `working-copy` or `working-folder`; an enum, never a path). While the snapshot
  names a `workingCopyRoot` (the chat works in its own git worktree), the
  explorer, editor, Quick Open and text search show that folder and send
  `working-copy` with the chat it belongs to (`chatFileIO`); the project home
  keeps to `workspace`. With a working folder attached to the chat the explorer shows it as a second root,
  and `workingFolderStatus` supplies its absolute `root`, `access` and the
  files this chat changed there (`changes`, each with `runId` + `undoPath` for
  `revertCheckpointFile`). Send the displayed chat's `sessionId`;
- `workspaceFilesRevision` (state snapshot and `statePatch` key, reduced in
  `chat-stream-reducer.ts`) is the only live-refresh trigger: on a change the
  explorer re-lists the root and expanded folders and the editor re-reads open
  files (clean tabs reload in place, dirty tabs ask, missing files keep their
  buffer as "Deleted from disk"). No client-side file watcher or polling;
- explorer operations announce renames/deletions on the client file-event
  channel (`src/domain/workspace-file-events.ts`) so tabs and the Quick Open
  history follow the file; the disk watcher remains the authority for content;
- browser storage holds only per-viewer conveniences (explorer expansion per
  workspace root, editor word wrap), every access guarded;
- CodeMirror types stay inside `src/features/editor/editor-*.ts`; feature code
  depends on the `editor-adapter.ts` interface only.

### Worktree chats (Code)

The runtime does every git step; the client picks, confirms and reports
(`domain/session-worktree.ts`, `app/use-session-worktree-commands.ts`). Each
call names its chat with `sessionId`:

- start: the composer of a new code chat picks "Project folder" or "New
  worktree" (with an optional branch name). A start view creates the chat with
  `createSession { useWorktree, branchName? }`; an open chat without messages
  calls `startSessionWorktree { sessionId, branchName? }` before its first send.
  When the worktree cannot be made (`worktreeError`, `success: false`), the
  text stays in the composer and nothing is sent into the project folder;
- the file tree's branch row (from the `gitStrip` scalar; `workingCopyRoot`
  tells a worktree chat apart) offers, for a worktree chat only:
  `loadSessionWorktree` when its menu opens, `mergeSessionWorktree { sessionId,
message? }` (the message is drafted with `draftGitCommitMessage { paths }`
  and only sent for uncommitted files), and the discard below. A `conflict`
  answer offers to send the chat an ordinary message asking it to combine both
  versions; `project_changes` names the files in the way;
- discard: `discardSessionWorktree` with one flag per confirmed loss, from the
  sidebar row or the branch row;
- a sidebar row with `worktreePath` carries the branch mark.

### Design folders (sidebar tree)

A design folder (UI: "Project") groups designs; the runtime owns every rule
(membership, system inheritance, loose designs after a delete). The client
reads `listProjects.designFolders` and a design's `design.folderId` /
`ownDesignSystem` / `origin` through `domain/design-folder.ts` and
`readDesignFact`, and mutates only through `createDesignFolder`,
`updateDesignFolder`, `deleteDesignFolder`, `moveDesignToFolder`,
`attachDesignFolderReadOnlyPath` and `createChatProject.design.folderId`
(`app/use-design-folder-commands.ts`; not session-scoped, one request line
for refusals, a re-read of the project list on success). The Design sidebar
tree (folders › designs › the open design's chats) is arranged by
`features/design/design-folder-tree.ts`; which folders are open is the only
client-owned state, in browser storage (`mokun.designFolderExpanded`).

Share's "Keep working in Mokun" group and "Open in Design" are the same plane's other two
edges, again runtime-owned. "In a chat project…" opens one dialog
(`features/design/DesignHandOffDialog.tsx`, state in
`app/use-design-hand-off-choice.tsx`, entered from `useDesignHandoff.toChat` /
`toChatFor`) that sends a design to a chat project (`handOffDesignToChatProject`:
a copy plus provenance in the target's `library/`, never a live link; the
design's `origin.projectId` is preselected; the result's `openRef` is the copy's
first page, which the finished dialog's "Show page" opens in the Canvas of a chat
of that project, `application/design-hand-off.ts`). "Have it built as an app…"
(`toCode` / `toCodeFor`) opens the code picker (`prepareDesignHandoff`). The sidebar and
card menus offer the same two entries (`contracts/ui-actions.json`: `design.toChat`,
`design.toCode`). Every "Open in Design" is the
one dialog (`features/chat/OpenInDesignPanel.tsx`, runtime call in
`app/use-open-in-design.ts`): the chat page's entries (file cards, library
tiles, overview) and the Canvas header's primary ask it with
`openInDesign { sessionId, ref, folderId?, duplicate? }`, the Code tab's
entries with `openRepoInDesign` (below); then the Design tab opens the new
design. One gate says which pages can go (`canOpenInDesign`, runtime rule
`isDesignSeedablePage`, on `listChatFiles` entries and
`listChatArtifactPreviews` pages — no run count or age). A design already
started from the same source is answered as `existingDesignId` (nothing is
made): the dialog then offers "Open the existing design" or "Create another"
(`duplicate: true`). A library entry's `handedOffFrom` is read by
`domain/design-handoff-source.ts` and worded "From <Project> / <Design>" on the
Library page and the inspector tile.

Every copy between surfaces (open in Design, a hand-off, a promotion) carries the
runtime's lineage record: `lineage { source, base?, target, at }` on
`listChatFiles` / `listProjectArtifacts` entries and `listChatArtifactPreviews`
pages, and as `start` (a `copy` change, never a step) of `designPageHistory`.
`domain/artifact-lineage.ts` decodes it, tolerantly; `handedOffFrom` and
`sourceSessionId` are derived from it by the runtime. `design.origin` is the same
source (`kind` chat or workspace; a workspace origin has no chat to name, so
`readDesignOrigin` leaves it out). `domain/artifact-provenance.ts` words the
source ("From your chat “X”", "From the design “X”", "From your app “X”", "From the
library"; "Copied from …" for the `start` row of a page's History) and says where
a click leads: the `provenance` chip of the `design.preview` and `canvas.page`
bars (`features/chat/ProvenanceChip.tsx`, followed by `app/use-provenance.ts`)
opens the chat with the page in its Canvas, the Design tab on that design, the
Code tab on the window's workspace with the page in its Canvas, or the Library
page; a source the client can no longer reach is worded as gone and is no
button. An app source that is not this window's folder opens like the code
switcher's recents (`useNativeShellWiring` `openRecentWorkspaceSpace`, the native
lease; the page pin is dropped as the window relaunches on the folder); the
native recents leave out a folder that is gone, so a source missing from them is
worded as no longer available (without a native shell: "not open in this
window"). `base` is the source unit's version at copy time for the newer-version
check.
That check is the runtime's: `lineageFacts { sourceNewer?: { modifiedAt },
sourceGone?, copiesNewer?: [{ target, modifiedAt }] }` rides next to `lineage`
on the same listings (`domain/artifact-lineage.ts` `readArtifactLineageFacts`,
tolerant, absent when empty). Data only; a client words it and never compares
versions itself: `provenanceView(lineage, facts, world)` makes the chip "Newer
version in “X” · View" for a copy with `sourceNewer` (View = the chip's route to
the source), "(no longer available)" for `sourceGone`, and a quiet "Changed in
Design · View" (or the library / the app) on a source page with `copiesNewer`
(the newest copy this window can open). A copy's chip carries a small menu with
"Disconnect": `disconnectArtifactCopy { sessionId, ref }` deletes the copy's
lineage record and its copies-index entry (the files stay), the listing then
carries no `lineage` or `lineageFacts` for it and the chip is gone.
Taking the newer version over is two session-scoped methods on an HTML page that
is a copy (a chat's `artifacts/` page or a library page; never code):
`previewTakeOver { ref }` answers the three-way merge per element against the
page the copy started from (`changes [{ id, side: theirs|ours|both, action, tag,
text? }]`, exact `counts`, `conflicts`, `twoWay` when the copy kept no base,
`upToDate`, `modifiedAtMs`), and `takeOver { ref, choice: theirs|ours|both,
resolutions?: { [id]: theirs|ours }, expectedModifiedAtMs? }` writes the merge as
one new version through the page's checkpointed write (the page's own undo takes
it back; `stale`, `page_busy`) and makes the copy current. `both` also writes the
source page as a sibling variant (`variantRef`). `domain/design-take-over.ts`
decodes both, tolerantly (an unknown `side` reads as a conflict); the element
name comes from `domain/design-element-name.ts`. Codes: `not_a_copy`,
`source_gone`. The "Newer version in …" chip's click opens `TakeOverDialog`
(`use-take-over.ts`, wording and buttons in `domain/design-take-over-sheet.ts`):
no conflicts: "Take over" / "Not now"; conflicts: "Which version do you want to
keep?" with the source's chip words, "Yours", "Keep both" and a folded per-element
list where one conflict can be flipped (`resolutions`). A refusal shows the
runtime's own phrase; a landed answer closes the sheet and the files-changed
notice reloads page and listings; `variantRef` opens the new variant. The chip's
menu then carries "Show the original" for the way to the source.

A code mockup (`code.mockup`) has Compare with the running app in the Canvas's
"…" menu: `compareMockupWithApp { ref, url, device?, confirmedHost? }`
(session-scoped, never the Companion) runs the verify core's `compare_to` for
the mockup against the running route at the Canvas's device and answers `{
identical, differences: [{ kind, subject, property, mockup, app }], omitted,
appUrl, mockupPngBase64, appPngBase64 }`. The runtime owns the address policy:
a loopback `url` loads unasked, any other host answers `compare_host_unconfirmed`
with `host` until the request names it again as `confirmedHost`; metadata and
link-local addresses are refused (`url_refused`), anything but plain http(s) is
`url_invalid`. `domain/compare-app.ts` decodes the answer to compared /
needsConfirmation / failed and words each difference from its `subject` and
`property` (`canvasCompare.*`); the addresses used are remembered per workspace
in browser storage (`features/chat/compare-addresses.ts`). The probe reports no
selector, so a difference is text only.

The Code tab has the same edge from the other side: `openRepoInDesign
{ seedPage?, outputType?, name?, folderId?, duplicate? }` is answered by the
code runtime the window is connected to (it uses its own workspace; there is no
path on the wire) and writes the shared project store; the Design tab then
opens the returned `project` through the same step as `openInDesign`
(`app/use-open-in-design.ts`). It is offered through the same dialog from the
workspace popover (no `seedPage`), from `.html` rows of the explorer's context
menu (the page's workspace-relative `/` path; `.pptx` rows too) and from the Canvas header for a
pinned workspace page, a code mockup or a PowerPoint file included, only while the Code tab is shown.
A `.pptx` (a chat's `artifacts/` file the runtime flags with `canOpenInDesign`, or a workspace
`seedPage`) becomes a deck page in a design of output type `deck`; a file the runtime cannot convert
is the typed failure `presentation_not_opened`.
A typed `designFailure` is shown with the runtime's own `design.error.*` wording
in the dialog.

The Canvas header is the `canvas.page` bar of `contracts/ui-actions.json`
(`features/chat/canvas-bar.tsx`, table `ui/actions/ui-bars.ts`): Preview /
Source, the element tool, device and Export fold into "…" by the contract's
widths, Open in Design is the primary, and the overflow follows the contract's
order. A code mockup exports like a chat page, but only the stills the export
route makes of an `@fs/` page (`pdf`, `png`, `html`; `zip` and the deck formats
are refused): the client offers `FS_PAGE_EXPORT_FORMATS` because no listing
names such a page.

Which tools a Canvas page has is its kind's row in `pageKinds` of
`contracts/ui-actions.json` (`ui/actions/ui-page-kinds.ts`, `ui-actions.test.ts`).
The runtime names the kind once: `canvasPageKind { ref }` answers `chat.page`,
`design.page`, `code.mockup`, `repo.page` or `office.file` (a `.pptx`: the Canvas
previews it and its only tool is Open in Design, as the primary) with the page's
`modifiedAtMs` (`app/use-canvas-page-kind.ts`; the Canvas writes an absolute path as its
`@fs/` ref and asks nothing for a file that is no HTML page or PowerPoint file; no client
derives a kind from a path). Until the answer arrives a page has no review
tools. A page whose kind has `comment` gets `useCanvasPageReview`: pins and
versions, and with `edit` the selection card's Change tab (`DesignSelectBody`
with the Design preview's `useDesignEdit`, live preview in the frame through
`ArtifactPageReview.editing`, quick edit through `select.quickEdit`) and
Undo / Redo — for a code mockup too, written by the runtime through the
user-write owner. The tools a kind lacks show their route in "…" (each routed
action once, never the primary again): "Improve in Design" beside Open in
Design.

## 6. Native command and capability contract

Native commands are narrow, registered explicitly and scoped to the trusted main
webview. No production command provides generic shell execution, arbitrary URL
fetching or arbitrary filesystem access.

Required command families:

```text
runtime: connect, execute canonical action, disconnect, stop owned runtime
files: create scoped picker grant, consume grant for one approved operation
desktop: safe external open/reveal, window controls and menus
credentials: get/set/delete named product credentials without renderer persistence
preview: create/revoke a scoped preview handle
capabilities: report measured platform/backend availability with reason
updates: check/download/quiesce/install only after signing is configured
companion: status/enable/port/network opt-in/rotate for the runtime-owned
           `gui run --companion` process; token only via explicit copy
```

Every command requires:

- a typed request/response contract;
- input bounds and canonicalization at the native boundary;
- explicit Tauri permission and allowed webview;
- success and denial tests;
- threat classification in the active tracker or security inventory;
- observable structured errors.

Conformance: `permissions/desktop.toml` grants exactly the registered custom
commands (threat classes: transport / files / preview / credentials /
desktop), and `command_permissions_test.rs` fails the build when the
registered, granted, and build-manifest command sets drift — a missing
build-manifest entry denies the command at runtime even when granted.

## 7. File grant contract

The renderer may request a user-driven picker, but the returned grant is opaque.
It must not receive a path that can later authorize an unrelated privileged
operation.

A grant is bound to:

- canonical selected resource;
- file or directory kind;
- allowed operation;
- requesting webview/window;
- creation time and short expiry;
- single-use or explicitly documented reusable semantics.

Rust consumes and invalidates the grant. Runtime actions receive only data or a
scoped operation produced from that grant. Forged, expired, replayed, replaced,
symlinked/junction-escaped and wrong-operation grants fail closed.

Current conformance: workspace grants carry an opaque one-shot id plus a
durable native lease (the recent-workspaces record). Rust resolves both
authorities; the renderer's persisted `root` is display-only and native boots
fail closed without a lease. Reconnects replay the lease, never the consumed
grant. The raw-root connect path survives only for the owned-runtime reuse
(empty root) and backend-relayed chat-project roots — a runtime-issued chat
lease is the tracked residual. Project document attach/remove and read-only
path adds consume the native picker grant in Rust and forward the resolved
path to the canonical runtime action; the renderer never learns the path.
The resolved path is `recent_workspaces::canonical_path` (the plain spelling:
Windows `canonicalize` returns `\\?\C:\…`, which the runtime's containment checks
read as another volume than `C:\…`; the runtime strips the prefix too, for
records written before, `stripWindowsVerbatimPrefix`).
Chat attachments follow the same rule: the multi-file picker and main-window
OS drops issue one-shot `chatAttachment` grants (folders refused), Rust
consumes them into `attach {path}`, and `execute_runtime_action` refuses a
renderer-chosen `path` on `attach` / `attachImage` / `attachDocument`.
`cancel_runtime_action {requestId}` ends the action in flight under that request
id (the renderer's abort of one request; Rust keeps the table).
In-memory sources (paste, browser fallback) use inline `{data, filename}`.
A chat project is named by its id, never by a path. The runtime's settings, skill, MCP, memory
and knowledge methods take the project's root as `workspaceRoot`, which the generic transport refuses from
the renderer. A project's home passes the id on the side (`RuntimeClient.execute` option `projectId` → the
`project_id` argument of `execute_runtime_action`, `install_skill_from_grant`, `export_skill_to_save_dialog`
and `set_working_folder_from_grant`); Rust resolves it to the root `listProjects` reports for that id and
writes `workspaceRoot` itself (`project_addressing.rs`, only for `PROJECT_ADDRESSED_METHODS`; an unknown id,
a project without a root or another method is refused). `application/project-port.ts` mirrors the method
list (pinned by `project-port.test.ts`).
Adding files to a project (`addChatProjectLibraryFile`, path key in `renderer_paths.rs`) uses the same
one-shot `chatAttachment` grant a picker (`show_chat_attachment_picker`) or an OS drop issues;
`add_project_library_file_from_grant` consumes it and forwards `{ id, path }`, one call per file
(files only: the drop bridge refuses folders). A project's files list (`LibraryBody`) is one listing
(`listProjectArtifacts`): Keep (`promoteChatArtifact`) moves a chat's file into the project, Always in
context is `setChatProjectFileInContext`, Delete (`removeChatLibraryEntry`) returns a `deletedId` for
Undo (`restoreDeletedProjectFile`) and the recently-deleted store keeps the runtime's `expiresAt`.
Archiving a project is `updateChatProject { archived }`; the client lists archived projects through
`listProjects { includeArchivedProjects }` and drops the chats of an archived project from the tree itself.
Opening a displayed path (`open_managed_path`) needs no grant: the path must
resolve inside the managed roots (data dir, owned workspace, folders picked this
session) or inside a folder the runtime's document index keeps searchable.
Rust asks its live runtime connections itself (`getProjectKnowledgeStatus` →
`sources` and the failed files of `other`, `indexed_roots.rs`); the renderer
neither supplies the list nor picks the connection.

What "open" does is decided in Rust from the resolved file (`file_open.rs`) with the lists of
`contracts/canvas-renderers.json`, by who names the path:

- `open_managed_path` (links, citations, chips, generated files) takes a path the model may have written:
  a folder opens, a document of `systemOpen` without an executable bit goes to the default program,
  everything else is only shown in its folder.
- `open_page_in_browser` ("Browser" / "Open" on a generated web page) opens a copy under the app cache that
  carries a no-network policy; for a chat page it is the runtime's single-file export.
- `open_project_file` (explorer, editor, a code project's files) takes only a path inside a project folder
  the shell knows (owned workspace, picked or recent folders, indexed folders; never Mokun's data folder)
  and opens the file itself, except what the system would run (`programs`, an executable bit on an
  unknown type, on Windows what the shell calls dangerous or a command), which is only shown.

The client offers "open" on a generated file only where something opens (`canOpenOutsideApp`), and the
reveal label otherwise.

A folder with local models reaches the runtime only through `use_model_folder_from_grant` (picked) or
`use_listed_model_folder` (one the runtime already lists in `getLocalLibrary`); `open_model_folder` shows a
listed folder itself, and `show_model_file` points at the file of a listed model without opening it.

## 8. Preview contract

Artifact content is untrusted.

- static HTML is sanitized, script-free and rendered without main-origin privileges;
- interactive HTML uses a separate unprivileged origin or webview;
- preview content has no Tauri commands, IPC token, main-window DOM/opener access,
  unrestricted navigation, filesystem access or unrestricted downloads;
- relative subresources are authorized to the selected session/artifact only;
- preview handles and object URLs are bounded and revoked;
- large binary/media content uses bounded or streaming access, not global base64 state;
- capability-denial tests use hostile content and run against the packaged app.

Whiteboards are not artifact HTML in this sense. The canvas mounts the shared
editor core (`@mokun/runtime/whiteboard-editor`, bundled app code) in a shadow
root and renders the board from the **normalized spec** returned by the
`loadWhiteboard` action — text escaped by the renderer, colors `#rrggbb`,
links https, images `data:image/*` only. No artifact file, artifact script or
artifact-authored markup executes in the main window; the board file's own
embedded editor never runs inside Tauri. Save/export use the generic runtime
action path (`saveWhiteboard` / `exportWhiteboard`), no new native command.
`WhiteboardCanvas.test.tsx` pins that hostile board text renders as text.

Chat HTML pages (the Canvas, the inspector's Preview, Present) run in the
Design preview's frame (`features/inspector/ArtifactPageFrame.tsx` =
`DesignPreviewFrame` + `app/use-design-frame.ts`) on the same scheme described
below — one transport for every HTML page; there is no `srcDoc` preview and no
separate preview window. The inspector's Source view stays the bytes path.

Design preview: the Design tab shows its page in an iframe of the main
webview, never in the chat's Chromium pane. Rust stages one page per token
(`stage_design_preview`) and the `mokun-design:` scheme
(`src-tauri/src/design_preview.rs`) proxies the runtime route
`/api/artifacts/<sid>/<ref>?view=design[&version=|&draft=1]` with the private
token — the page's own folder only, no hidden segments, main webview only;
`view=design` on every request of the folder (a page reached by a link gets
the agent too), `version` and `draft=1` only on the staged page — a ref is a
chat file (`artifacts/…`, `library/…`) or `@fs/<absolute path>` of a working-folder
file (`artifact_preview::validate_ref`: structure only, the runtime's preview
gate decides; `prepare_artifact_preview` takes both, exports only chat files) —
and every answer carries the runtime CSP plus `sandbox allow-scripts allow-modals
allow-forms` (the iframe attribute is the same), so the frame has an opaque
origin and no Tauri IPC even without the iframe attribute; page dialogs show
the webview's own, form `submit` events fire (real submissions stay refused by
`form-action 'none'`), file inputs need no token. The page
agent talks to the host by `postMessage` only (types
`@mokun/runtime/design-preview-agent`); every message is untrusted data.
The host follows what the frame shows: a link inside the page moves the frame
within its folder and the agent's `ready {url}` names the file
(`domain/design-frame-url.ts`); a design page becomes the pick, any other file
the shown page (`app/use-design-shown-page.ts`) — pins, select, Edit and History
act on it — and the frame never navigates again for a followed
link (it loads only what differs from what it shows; a `ready` of an older
load is dropped by its `r=` number). A link shows the current file, so an
earlier version on screen ends. The reported URL is page data: a followed
page counts only inside the staged page's own folder (all its token reaches)
and only as an HTML file.
While the model streams a page write, the running step carries
`designDraft {ref, revision, startedAt, visible, chars}` (`domain/design-draft.ts`; a draft that is not `visible` yet — a head, an unfinished script — is not read) and the frame shows
that page's draft instead of the pick: the draft ref is staged like any page
and loaded as `?draft=1&rev=<revision>` (the `rev` and `r` counters only make
each load a URL of its own and never reach the runtime), reloaded per
revision no more often than every 700 ms with the scroll kept, with a
"Drafting…" badge; select, Edit, Comment, Present, Share and the other verbs
wait with the reason while it lasts, and when the step settles the frame loads
the page itself once more (`app/use-design-frame.ts`). A deck page reports its
shown slide (`deck`) and obeys `deckGo`; Present then offers the presenter view
(`features/design/DesignPresenterPanel.tsx`: the next slide as a second frame
of the same URL with the slide's address hash, the speaker notes from
`getDesignDeckNotes`, a clock) and the arrows, space and Page Up / Down turn
the slides. The running step of a sub-agent (a direction page) carries the same
draft in `subAgentRun.steps[].designDraft` on the run's start notice; the frame
and the Canvas follow the draft that is the page on screen, else the first
(`chooseDraft`, `useDesignDraft`). Undo and redo of the shown page, whoever
changed it last, are `designPageHistory` / `undoDesignPage` / `redoDesignPage`
in the page's chat (`app/use-design-page-history.ts`): ⌘Z / ⇧⌘Z (Ctrl on
Windows and Linux, Ctrl+Y redo on Windows) outside text fields, the overflow /
More entries, disabled while the lists are empty, the chat runs
(`page_busy`), the page left its history (`stale`) or a draft or an earlier
version is on screen; a step names the change it shows as next (`expectedId`),
reloads the page and rebases Edit's baseline on its `modifiedAtMs`. With the page panel's Change tab on an element (its edit view)
open on an element the host sends `setDirectEdit {enabled}` (again
after every load); a `directEdit` gesture is written as it is through
`editDesignPage` against Edit's baseline (`app/use-design-direct-edit.ts`), its
saved rules are shown with `setPreviewStyles` until the listing reports the
write, a reorder keeps the element selected under its new selector, a refusal
loads the page again and shows the runtime's text. The selection bar's and the
collection bar's sentence is `requestDesignAction` kind `quickEdit`
(`app/design-quick-edit.ts`), one job of the element for as long as the request
is open (`app/design-element-jobs.ts`, state beside the select mode in
`use-design-element-jobs.ts`): the pick stays, its bar waits (hidden, still
mounted so the sentence is kept) and the element carries "Mokun is changing
{name}…" with Cancel (`DesignElementTag`, where the bar sat; a tag whose element is
not the outlined one is listed at the foot of the page). Cancel aborts the request
(`AbortSignal` → `RuntimeTransport.execute(…, {signal})` → the native
`cancel_runtime_action` command drops the HTTP request, which the runtime reads as
its caller giving up: nothing written, no turn). The answer `fellBack: false`
carries `runId`: the pick ends, the tag reads "Changed by Mokun" with "View before"
(`useDesignVersions.showRun` → `version=<runId>`) and "Undo" (`undoDesignPage`
with `expectedId: runId`, a refusal shows in the bar's error place) until the next
click, pick or step; the page keeps the element outlined (`select.outlined`) so the
tag has a box. `fellBack: true` means the runtime already sent it as an ordinary
turn, the client never sends it again: the existing notice stays and the element
carries the same tag until the chat stops generating, Cancel being the chat's own
stop. A picked image (the page agent's `image` facts → `DesignEditTargetView.image`,
kind `image` in `domain/design-edit-view.ts`) gets Replace (a picture chosen with
an `<input type=file>` restricted to png/jpeg/webp/gif/avif → `attach` inline →
`editDesignPage` kind `image`), a fit menu (`object-fit` through the edit
session) and alt text (kind `attribute`), in the bar and in the panel's Image
section (`app/use-design-image-controls.ts`); the Canvas bar keeps only the fit.
History rows lead with `by` and `kind` of `listDesignPageVersions`
(`domain/design-version-row.ts`). A page the design system's source changed (`drift`: `components`,
`tokens`) shows "Styles changed" in the preview bar and the Canvas header
(`features/chat/DriftMark.tsx`) and, beside it, "Update pages": `requestDesignAction`
kind `restyle` with `changed` (the page's `drift` names), sent into the page's
chat like any design action; the runtime rebuilds the page and the design's
other pages that use those parts (disabled while a run goes or an earlier
version is shown). The design settings panel lists, under "Colors and sizes of this page", the controls a page declares for itself first
(`getDesignPageTokens` `tweaks`, previewed per control through
`editDesignPage` `preview` → `css` + `attributes`, the latter sent as
`setPreviewAttributes`), then the raw tokens no control drives; the edit view (`DesignEditView`: Text, Color, Spacing and a closed More by element kind, the page's colour tokens as swatches) also
offers padding, margin (one value or per side), radius, gap and display.
Every async completion of a Design hook (comments, versions, tokens, edit
save, preview list, export, notices and errors) applies only
while the project, chat, page and shown version it started on are still the
ones on screen (`app/design-action-target.ts`), and the actions that would
act on the current page (Share, Improve, Present,
Add to library) wait, with the reason, while an earlier version is shown.
Escape closes one layer at a time (the presenter view, Present, the board, a
select mode or card, Fine-tune, History), then leaves the expanded state (the
preview has no close of its own); the page agent also reports an Esc typed into the frame while no
mode is on, and the host takes it through the same layers and then leaves the expanded state
(`escapeFromFrame`; the Canvas does the same and never closes itself from there). The zoom chords
(`zoomKeyOf` of the agent protocol, the one table) typed on the pane's chrome zoom the page
(`features/shell/use-companion-zoom.ts`); typed into the page they arrive as `zoomKey`. The
board editor hands an Esc it has no layer for to the host and keeps ⌘Z / ⇧⌘Z to itself. In Present
the arrows turn the slides of a deck that has no other variant to step to (`use-design-present.ts`). A page that never says `ready`
(longer than the scheme's upstream wait, `DESIGN_FRAME_READY_TIMEOUT_MS`)
shows an error with Reload; a failed load answers a small inert page naming
the status, and Reload stages the page anew (the scheme keeps the most
recently served tokens).
A load never blanks the frame (`DesignPreviewFrame`): the next document loads in a second
iframe underneath the one on screen, stays at opacity 0 and takes its place one paint after
the agent's `ready` (or the iframe's `load`); only the newest document speaks and takes host
messages. The first load of a view appears when it is up. While a page is staged anew
(`use-design-frame-loader.ts`) the previous `src` stays; only a failed staging clears it.
Export (`save_artifact_export`) asks the destination first and renders or
records after it; one export runs at a time and `cancel_artifact_export`
stops it (a recording is filmed in the preview's device view). It answers
`{path, noteText}` from the runtime's `X-Mokun-Export-Note-Text`
(finished sentences, percent-encoded UTF-8, in the request's `X-Mokun-Ui-Locale`); the client shows
the sentences as they are and nothing when the header is absent. `pptx_image` is the
one-picture-per-slide PowerPoint. A recording is waited for twice the runtime's render deadline
(`renderJobDeadlineMs`, `contracts/client-transport-limits.json`). The export formats
and recording lengths are those of `contracts/artifact-export-formats.json`; the words of
a mockup comparison and the phases of a design-system import are those of
`contracts/design-compare-vocabulary.json` and `contracts/design-import-phases.json`. A refused design-setup or
link action reaches the renderer as the envelope's `error`, `reason` included. Design-system setup and "Link a repository or
website" take https website addresses (`urls`; the runtime captures them once);
`link_design_repository` forwards any address and the runtime decides. On Linux the
scheme is also registered as CORS-enabled on the WebKitGTK context
(`design_preview::enable_cors_on_linux`; wry registers it only as secure).
The frame keeps `allow-modals`: a prototype's `alert` / `confirm` / `prompt`
show the webview's own dialogs on Windows and Linux (silent in the macOS
dev build). A page that loops on them could hold the webview's process; this
is unverified on hardware and accepted over silently turning `confirm()` into
`false` for every prototype. Revisit by showing the dialogs in-app through
the page agent.
Devices are the frame at the device's CSS size scaled by CSS `transform`; the
mobile user agent of `contracts/design-preview-devices.json` is not applied
(an iframe cannot change it).

Network policy: every page frame answer carries the runtime's viewer CSP
(`contracts/artifact-network-policy.json`, set by `/api/artifacts`) plus the
frame sandbox; the app CSP admits `mokun-design:` in `frame-src` only
(`html-preview-csp.test.ts`). Fenced ```html snippets in chat stay an inert
`srcDoc` iframe under the app CSP.

## 9. Presentation and parity contract

The SwiftUI application is the product reference. Tauri must match its layout,
color, typography, spacing, density, control states, motion, keyboard behavior,
focus restoration, empty/error/loading states and responsive behavior.

Icons may use an equivalent glyph set. Platform-native font rasterization,
window shadow and unavailable macOS vibrancy may use reviewed tolerances. Every
other difference requires a named exception with rationale and screenshot.

Completion requires:

- pinned Swift reference commit and deterministic fixture/state metadata;
- paired light/dark captures at reference and minimum window sizes;
- Windows WebView2 and Linux WebKitGTK captures across supported scale factors;
- geometry within one normalized CSS pixel;
- approved non-icon pixel-diff tolerance with no unreviewed masks;
- captures for hover, pressed, focus, selected, disabled, loading, error and empty states;
- accessibility, reduced-motion and keyboard-only verification;
- no console warnings, visible layout shift or stale async content.

The current manifest status is `baselines-captured`, not pixel parity achieved.
The local comparator uses full-frame RGB data, rejects dimension mismatches and
fails while any paired screen is outside its provisional diagnostic threshold.
It does not yet implement icon-only masks or platform-specific acceptance.

## 10. Persistence and credential contract

Runtime/core remain the authority for sessions, projects, settings, memory,
skills and paths. Rust persists only native preferences and OS credential
handles. The renderer may display masked/absent state but never receive stored
secret values as general UI state.

A settings change writes only what it changed (`patchSettings`; the whole
`updateSettings` write only for a runtime without it), so clients of one shared
runtime do not overwrite each other. The secret sync patches the secret fields
alone, blank for native to fill. Still whole: the settings import. The fields
that hold secrets and their credential keys are those of
`contracts/settings-secrets.json` (runtime test and `settings_secret_injection_test.rs`).

Cross-project memory reuses the canonical chat-project `memoryLinks` manifest
field. The client may select at most eight existing, non-shared, non-self project
IDs; the runtime resolver expands those IDs as additional read scopes only.
Memory extraction and writes continue to target the active project exclusively.

Credential updates preserve three distinct intents:

- unchanged/masked;
- replace with a new secret;
- explicitly clear.

Custom provider slots require independent credential identity. An entered key
must never be silently discarded or cleared. Slot keys come from
`customSlotCredentialKey`; Rust `inject_settings_secrets` fills a blank
`customProviders[].apiKey` from the keyring and never overwrites a key the
renderer typed. In `patchSettings` it fills only the blank secrets the patch
names; `null` passes through as a removal.

## 11. Mandatory sandbox contract

Tauri local execution is allowed only when the existing runtime sandbox owner
reports effective required confinement. Tauri process cleanup, Tauri command
permissions and Windows Job Objects do not constitute a sandbox.

- retain existing `off | prefer | require` compatibility for other consumers;
- enforce non-downgradable `require` for Tauri untrusted execution;
- initialize through one runtime sandbox lifecycle and immutable policy lease;
- cover shell tools, builds/tests, analysis code, skill/project hooks and all
  equivalent subprocess owners that run agent- or project-authored code
  (`resolveShellSpawnPlan`);
- local stdio MCP servers are excluded by design (`docs/MCP-Integration.md`): they are
  user-consented tools (project-scoped servers need the trust prompt) that
  need network, home config or their own browser sandbox, which nested OS
  containment breaks. Their boundary is consent + the `mcp-child-env.ts` env
  allowlist + `mcp-tool-policy.ts`, never `resolveShellSpawnPlan`;
- language servers can execute project code (build scripts, proc macros,
  tsserver plugins) without a prompt: their child env is the shell-tool env
  (`buildUserToolEnv`, no IPC tokens or provider credentials); OS containment
  for them is an open item, not a waiver;
- filter product/provider/IPC/OAuth secrets and inherited descriptors;
- report backend identity, version, readiness, filesystem/network profile and
  structured unavailability reasons (runtime `getOsSandboxStatus`, measured by
  `shell-sandbox/os-sandbox-readiness.ts` — never inferred from the mode);
- refuse operations whose required protection cannot be enforced;
- never retry unsandboxed;
- cancel and dispose the complete process tree and temporary grants.

Linux and Windows packaged security tests define the supported profile. An alpha
label does not waive a failed security guarantee.

## 12. Update and release contract

The updater (`src-tauri/src/app_update.rs`) acts only for installs made by
`mokun-setup`: a Tauri bundle, a missing feed or a build without the release
public key reports `unsupported` and never touches the network. Registering a
partially configured updater is not allowed.

A staged update reports `ready { version, notes }`; `notes` is the release's
Markdown changelog from the signed manifest (null when the release has none).
The webview shows it as rendered text in a dialog with Later and Restart; an
update without notes keeps the plain Restart toast.

Before install:

1. block new actions;
2. save or surface unsaved drafts;
3. settle writes;
4. close streams;
5. stop owned runtime descendants;
6. verify the signed artifact;
7. install and restart or produce an actionable failure.

The Windows update feed is signed with the release key; an Authenticode signature
of the installer is open. A release also requires checksums, SBOM/provenance, clean
install/upgrade/uninstall evidence, packaged E2E, sandbox tests and accepted
visual comparisons on every supported target.

## 13. Contract change gate

Any wire, capability, persistence, security or presentation contract change must:

- update the existing canonical owner;
- include tests for both Swift and Tauri consumers where applicable;
- update this file and the active tracker;
- avoid parallel policy or schema implementations;
- keep the current app honestly degraded until the new capability is proven.

## Links from outside the app (`mokun://`)

The shell registers the `mokun` scheme (`tauri-plugin-deep-link`, `plugins.deep-link` in
`tauri.conf.json`; `register_all` at start on Windows and Linux) and only forwards URL text:
`src-tauri/src/deep_link.rs` emits `deep-link-url` once the webview has called
`take_pending_deep_links` (it drains what arrived before, then links are events; a second launch
hands its URL over through the single-instance arguments). The renderer parses
`mokun://agent/run?name=…&project=…&text=…` (`domain/agent-deep-link.ts`; any other URL is
ignored), asks for confirmation the first time per agent (the answer is remembered in client-local
storage under `mokun.agentLinks.allowed`, keyed on scope, handle, definition `source` and trust digest; an
agent whose powers are untrusted gets "Review and trust" instead), then calls `runAgent {external: true}`. The runtime
decides what the run may do; the shell and the link never carry permissions. Parsing (path case,
`+` as a literal plus, grapheme-safe `text` cut) is pinned with the Mac by `contracts/agent-deep-link.json`.

## Agent sentences and row status

The runtime words why an automation does not start and ranks its row status; a client branches
on the codes and shows the sentences as they are, in the connection's UI language.

- Every `{code, subject}` problem (`diagnostics`, `didNotRun`, `problems`, `blocked.problems`)
  carries `text` and `textShort` (the phone's form: no path or command, no step only the computer offers). The only codes a client
  decides something from are those of `contracts/agent-preflight-codes.json`; every other code is
  shown as its sentence.
- Run rows carry `reasonText` (and `reasonTextShort`), pending entries the same for `reason`;
  `reasonKey` is not for display.
- An agent row of `listAgents` carries `status` and `statusLabel`; a run row carries `notifies`.
- `editAgentGrants` refuses with `code` and a localized `error`. `suggestAgentName` with `handle`
  answers `valid`, `problem`, `reason` and a free `name`; the client holds no handle rules of its
  own (the link parser's `name` pattern is `contracts/agent-deep-link.json`).
- A `runAgent` that does not start answers a localized `error`; `triggerDiagnostics` rows carry
  a localized `message` beside `code`, `subject` and `detail`.

## Facts the runtime decides

A client reads these instead of deriving them; an older runtime omits them.

- `pendingPermission.presentation`: `canAllow`, `refused`, `flagged`.
- An IPC error: `reason` (`session_not_open`, `unknown_action`) beside the status `code`.
- A refused `readWorkspaceFile` result: `reason` (`file_not_found`, `not_text_file`) beside the
  `error` text.
- `listMcpConnectorCatalog` (params as `listMcpServers`): `installed` per connector.
- `listChatToolCatalog`: `tokensOn`, `tokensAll`.
- A companion's `listSessions`: `unlisted`, ids of chats that exist but are not listed.

## Agents in the background (tray, quit, time zone)

The runtime decides which agents exist, what is due and what waits
(`agentsStatus`: `keepAlive`, `tray`, `agents[].pending`); the shell only keeps the
app reachable and tells the person what stops.

- **Tray payload** (`tray_update`, `domain/tray-menu.ts` → `src-tauri/src/tray/payload.rs`):
  `keepAlive`, `attention`, `paused`, the already-localized `items` and labels. An agent row reads
  `title · next <runtime's wording>`; when the agent has a due occurrence that has not started
  (`pending`) the row says `title · due since <time>` instead, and a paused or untrusted agent
  keeps its own word. When the runtime reports an occurrence that did not run
  (`agents[].didNotRun`, no later real run) and nothing is due, the row says
  `title · Did not run at <time> — <worded reason>` (`diagnosticText`: a code this client does not
  know reads as the generic sentence, a subject only where that code's wording has a place for it)
  and the row's submenu gains `Check…` (`openAgentCheck`: the Agents page on that agent's editor
  with its readiness check; not offered for rows of the background chat-space runtime, which has no
  editor in this window). The payload shape did not change; only row text and one submenu entry.
- **Run-end notifications** (`domain/agent-run-notifications.ts`, `app/use-agent-run-ends.ts`,
  `use-attention-notifications.ts`): a settled unattended run (schedule, folder, outside link) is
  posted from `recentEnds` of the status of the runtime in front and, while a code project is in
  front, of the background chat-space runtime (`background_chat_status` carries the whole status,
  polled with the tray). Each entry with `notifies` true that has not been seen (key `sessionId` +
  `endedAt`, shared by both sources) posts once, a `blocked` entry without a chat to open; the
  first status of a source is a baseline, so
  runs that ended before the window looked never post. The runtime already applied quiet runs and
  the notify mode; the global notification level still applies. The chat's own generating → done
  edge posts nothing for a session listed in `recentEnds` (its effects run first, the status
  arrives with the chat's end); runs the person started (`@`, Run now, test) are not listed and
  still post through it.
- **Chat-space agents on the Code tab** (`app/agent-chat-space-run.ts`): a link, Run now or tray
  click for a chat-project or app-wide agent while a code runtime is in front starts through the
  background chat-space runtime (`background_chat_action`; allowed methods: `getAgentsStatus`,
  `setAgentsPaused`, `runAgent`, `listAgents`), never in the code workspace; a refusal with
  `errorCode: "wrong_runtime"` from the runtime in front is routed there too. That runtime's chat
  cannot be opened from the one in front, so the person gets a worded notice; with no chat runtime
  running the notice says so and nothing starts.
- **Quit** (`tray::policy::quit_step`): with `keepAlive` on and not every agent paused, the tray's
  Quit does not exit. The shell focuses the window and emits `tray-quit-request`; the webview
  asks ("Scheduled agents stop until you open Mokun again") and calls `tray_quit` or
  `tray_quit_cancel`. A Quit while the question stands unanswered, or with no window, exits. Closing
  the window never quits while `keepAlive` holds (it hides or minimizes), so it asks nothing.
- **Unsaved editor edits** (`tray_set_unsaved`): the webview reports whether any editor buffer is
  dirty. While it is, a Quit (tray or explicit) and a window close that would end the process
  (`CloseAction::Quit`) do not proceed: the shell emits `tray-unsaved-quit-request`
  (`{ agentsStop }`, true when quitting also stops scheduled agents, which the one dialog then
  names too; it replaces the agents question), the webview lists the unsaved files as
  "project › file" and calls `tray_quit` or `tray_quit_cancel`. A close that only hides or
  minimizes asks nothing, since the webview and its buffers stay alive. A repeated request while
  the question stands asks again (a double click on close); only the third goes through, so a
  webview that never answers cannot hang the exit. A `tray_set_unsaved` that changes the value
  (an edit, a reloaded webview) or a cancel resets the count.
- **Time zone** (`host_time_zone.rs`): the webview reads
  `Intl.DateTimeFormat().resolvedOptions().timeZone` and hands it over with `connect_runtime`
  (`timeZone`) and `set_host_time_zone` (window focus / visibility). Every action request (the
  attached runtime and the background chat-space probe `background_chat_status` /
  `background_chat_action`) and the WebSocket upgrade carry it as `X-Mokun-Time-Zone`. The shell
  keeps a value only if it is a short IANA-shaped token (header safety); whether the zone exists
  is the runtime's call. A changed zone is followed by one `getAgentsStatus`.
- **Login start** (`autostart_status` / `autostart_set`): one owner in the webview,
  `features/settings/use-autostart.ts`, shared by Settings › Background and the "Schedules need
  Mokun running" line in the agent editor and on the Agents page.
