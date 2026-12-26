# Design artifacts across Chat, Code and Design

How a design artifact (HTML page, deck, film, mockup, whiteboard, design system) moves between the
Chat, Code and Design surfaces, what each surface can do with it, and the target that brings the Mac
(`packages/swift-gui`) and Tauri (`apps/tauri-gui`) clients to feature and UX parity.

- **Visual version:** [design-flows.html](design-flows.html), a before/after page (map, app moments,
  capability matrix, journeys, findings with file:line evidence). Open it in a browser and switch
  between "Heute", "Ziel" and "Nebeneinander" at the top. The page is in German.
- **This file** is the working plan: decisions, work packages and their status. Update the boxes when
  a package lands, and keep the evidence in the commit body.

Read with [AGENTS.md](../../AGENTS.md): mechanisms over patches, one owner per concern, parity
through shared contracts.

## Diagnosis

Four classes explain the findings. Fix the class, not the instance.

1. **No identity across surfaces.** All five moves between surfaces are copies (`openInDesign`,
   `openRepoInDesign`, hand-off to a chat project, hand-off to code). No copy shows its source, no
   source knows its copies. Comments and pins stay behind (`design/design-unit-copy.ts`), version
   history restarts, a second click on "Open in Design" from Code creates a second design.
2. **Tools depend on where a file lives.** Chat page, code mockup, other repo HTML and design page
   each get a different toolbar. A mockup in the code Canvas has no export and no route to Design.
3. **Context is lost on a switch.** The Mac Design tab always lands on the overview, while Tauri
   keeps the open design. The Design sidebar starts closed. The iPhone hides designs.
4. **Words drift.** "Project" means design folder, chat project and code project in one dialog.
   Export, Share and Download name one action. "Board" is translated "Übersicht" in German.

## Decisions

- **Copies stay copies, but every copy is linked.** The runtime never mirrors live (a design must
  evolve on its own). A copy records source, base version and target. Both sides show when the other
  is newer, and the user takes it over with one click as a new, undoable version. There is no
  "linked or copy" question; "Disconnect" lives in a menu.
- **Code is not HTML.** Towards code, a hand-off is a delta (what changed since the last build).
  Towards design, only tokens and components travel. Per-element merging exists only between HTML
  versions (chat, library, design).
- **One toolbar per page, tiered.** Tier 1, the bar: at most six buttons plus one primary route.
  Tier 2, on the element: type directly, three matching controls, handles, one sentence as quick
  edit, comment. Tier 3, the panel: all page controls, tokens, design system, history. What the
  selection cannot do is not shown; what the surface cannot do shows the route to where it can.
- **Each artifact kind brings its own overview.** Website and variants: the board. Deck: the slide
  strip on the left, as in PowerPoint, which also reorders by drag. Film: the timeline below. Click selects,
  double-click goes in, the path at the top ("‹ Landing › Preise") goes back, Esc is a shortcut.
- **The whiteboard becomes the board of a design.** A `page` element already references a page and
  device. The board is where pages, variants, flows (arrows, derived from real links for websites),
  notes, source and built app sit side by side. A whiteboard is a board without pages. Not Figma: no
  vector drawing of UI; tiles show thumbnails and only the focused page renders live.
- **Plain language in the UI.** Team words (source, delta, merge, drift, tokens, hand-off, repo,
  h1) never appear in the app. See the word table below.

## Plain-language labels

English is the source string; German follows the glossary (`du`, infinitive buttons). Final wording
goes through `contracts/ui-actions.json` and `contracts/l10n-glossary/`.

| Concept                    | English                                | German                                      |
| -------------------------- | -------------------------------------- | ------------------------------------------- |
| One outbound button        | Share                                  | Teilen                                      |
| Share group: files         | Save as file                           | Als Datei                                   |
| Share group: continue      | Keep working in Mokun                  | In Mokun weiterarbeiten                     |
| Hand off to a chat project | In the chat project “X”                | Im Chat-Projekt „X“                         |
| Hand off to code           | Have it built as an app                | Als App bauen lassen                        |
| Remove the link            | Disconnect                             | Verbindung trennen                          |
| Other side is newer        | Newer version in Design · View         | Neuere Fassung in Design · Ansehen          |
| Both sides changed         | Which version do you want to keep?     | Welche Fassung willst du behalten?          |
| Design-system drift        | Your app has new colors · Update pages | Deine App hat neue Farben · Seiten anpassen |
| Provenance                 | From your chat “X”                     | Aus deinem Chat „X“                         |
| Linked page in Canvas      | Continue in Design                     | In Design weiter                            |
| Board                      | Board                                  | Board (not „Übersicht“)                     |
| Selection card tabs        | Change · Comment                       | Ändern · Kommentieren                       |

## Parity mechanism

Parity must not depend on two people remembering the same thing. Extend the existing owners:

- `contracts/ui-actions.json` already pins label, Phosphor glyph and SF Symbol per action, mirrored
  by `apps/tauri-gui/src/ui/actions/` (`ui-actions.test.ts`) and `Mokun/App/MokunActions.swift`
  (`MokunActionsContractTests`).
- Add **bars**: for each shared toolbar (Design preview bar, Canvas header), the ordered action ids,
  which one is primary, and the fold order for narrow widths. Both clients render from it, and both
  contract tests fail when a client's bar differs.
- Add **surface capabilities** (stage 2): per page kind (chat page, code mockup, repo HTML, design
  page, deck, film, whiteboard, Office file) the tools available, and the route for the rest.
- Add a **never-in-UI word list** to the glossary, checked by
  `scripts/release/l10n-glossary.inventory.test.mjs`.

## Work packages

Each package lands in both clients in the same change and is one commit (or a short series of
one-concern commits). Status: `[ ]` open, `[~]` in progress, `[x]` done (commit in parentheses).

### Stage 1: place and words (clients)

- [x] **1.1 Tab return.** Mac Design tab reopens the open design (drop `designStore.open(nil)` in
      `Views/ContentView.swift`), as Tauri does. Design sidebar open on first visit in both clients.
      Mac leave-guard for unsaved Edit/Tweak changes. ⌘1/⌘2/⌘3 switch Code, Chat, Design.
      (`edafe0d6a`…`1a2543d13`, `d6f660c44`. The search palette keeps its own ⌘1-3 while open.
      Open: the Tauri native macOS menu in `desktop.rs` has no View items yet; Tauri keeps the
      sidebar choice per session only.)
- [x] **1.2 Bars contract.** `bars` in `contracts/ui-actions.json` with order, primary and fold
      order; Design preview bar in both clients renders from it; contract tests pin it.
      (`081640298`…`3b5c81e63`, `cbab398b8`, `366be388d`. Open: fold widths are estimates, check
      them in both apps; D2 back button placement, D5 comment toggle vs split menu.)
- [x] **1.3 Hand-off lands on the file.** After a hand-off to a chat project, open the handed-off
      page in that chat's Canvas instead of the project's last chat. (`ded5ff594`…`8adc9f6ef`,
      `47a7a42b3`. Open: not clicked through in a running app.)
- [x] **1.4 One way into Design.** "Open in Design" in the Canvas header for every HTML page
      including code mockups, one gate (`canOpenInDesign`), one dialog for chat, workspace and
      explorer entries, and an existing design for the same source is offered instead of a
      duplicate. (`a2b7343b6`…`02afad1c8`, `ccbd38301`. Canvas header is the `canvas.page` bar;
      code mockups export PDF, PNG and HTML. Open: the existing design is offered after confirming,
      not when the dialog opens; Mac-only "Open in Window" (C3).)
- [x] **1.5 Selection card and controls.** "Change" is the first tab of the selection card, comment
      the second. Page controls (tweaks) get a "Controls" button in the bar when the page has any.
      (`35cbc7957`…`e46c64d91`. Quick edit submits through one `design.applyEdit` action. Open: no
      image-specific controls yet; the Tauri Canvas card stays comment-only.)
- [x] **Parity sweep** of the local Mac/Tauri audit: nearly all wording and presence rows were
      already closed; D19 and D23 closed in `2a5d3a902`. Left on purpose: D2, D11, D20 (layout
      decisions), D31 (Tauri reveal outside managed folders), D32, C3, C22 (Mac-only window
      features), S3 (shortcut rebinding in Tauri), S22/S23 (document only).
- [x] **1.6 One Share.** Share merges export and hand-off (groups "Save as file" and "Keep working
      in Mokun"); the Canvas uses Share too. Plain-language labels from the table. "Board" in German.
      Never-in-UI word list in the glossary. (`fe403646c`…`1ad13b014`. `design.handOff` became
      `design.toChat` / `design.toCode`; drift reads "Styles changed"; element names come from
      `contracts/design-element-names.json`. In es and zh the board and the whiteboard share one
      word, which matches the decision that a whiteboard is a board without pages.)
- [x] **1.7 Docs.** GUI guide section for the Design tab (today it only describes Code and Chat).
      Code map: drop the link to the missing `docs/tracker/Design-Tab-Plan.md`. (`a5af77927`…
      `af3fecb58`.)

Stage 1 verified on `af3fecb58`: typecheck, format:check, full Tauri suite, full Swift suite, Node
suite (the remaining reds were load timeouts that pass in isolation). Not done anywhere yet: a
click-through of both apps and the acceptance tasks with users.

### Stage 2: identity and capability (runtime + clients)

- [x] **2.1 Lineage note** written by `design/design-unit-copy.ts` for every copy (source, base
      run, target), exposed on the preview listings. (`e6e1577ea`. `tools/artifact/artifact-lineage.ts`,
      stored in `<copy>/.mokun/lineage.json`; base is a content hash, not a run id. Open: no reverse
      index yet, so a source does not list its copies; 3.1 needs one.)
- [x] **2.2 Comments and pins travel** with a copied unit; earlier history is summarized.
      (`76076e229`. Open pins travel; history gets a `start` entry from the lineage.)
- [x] **2.3 Surface capabilities contract** per page kind; Canvas checks in `ChatCanvasPane.swift`
      and `use-canvas-page-review.ts` are replaced by it. (`pageKinds` in `contracts/ui-actions.json`,
      IPC `canvasPageKind`; code mockups are editable through the user-write owner. `f88c16cad`
      fixed the meeting point with 2.2.)
- [x] **2.4 Provenance chip** with a route back, in Canvas and Design. (`e542274ac`…`987df4ebf`, `784225d01`. Also D5: one comments
      toggle in the Canvas; the comment tool opens the Comment tab. Open: Tauri does not check that a
      source folder still exists and cannot open another workspace from the chip; the design chip opens
      the design, not the page.)
- [x] **2.5 Selection card in every Canvas** (one component, also chat and code Canvas).
      (`fb1459d7b`…`e4f3d2138`.)
- [x] **2.6 Board prototype:** zoom into a board tile with the page agent running inside. Focused
      tile owns pointer and keys until Esc; ⌘Z targets the last focused history. Prove on Mac and
      Tauri before 2.7. (`8915cd379`…`fb1638304`.
      Overlay approach holds on both clients; one zoom state machine. Open, taken by 2.7: Mac dives
      the board while Tauri grows the page out of the tile; a page can flash blank while loading.)
- [x] **2.7 Open by content:** websites and collections open on the board, a deck in its slide
      view, a film on its timeline. (`9268d01c8`…`b2030e87a`. Same grow-out-of-the-tile zoom on both
      clients, revealed once the page painted.)
- [x] **2.8 iPhone** lists designs for viewing and commenting. (`16ec73c47`, `16cb4bcb0`. Page-level
      comments only. Open: the Companion XCTest suite and screens were not run, no simulator runtime
      is installed on the build Mac.)
- [x] **2.9 Office slide into Design** through `convertSlideToHtml`. (`099f0eafa`…`1214f892d`. A
      .pptx becomes a deck page with notes; hidden slides dropped, slide titles are not headings yet.)

- [x] **Look parity:** one button spec for both clients (`contracts/button-spec.json`, parity tests
      in each client) and every page-agent paint color in `design-preview-agent/overlay-colors.ts`.
      (`dd2fafe2b`, `32f8bff57`.)

Known red outside this work: `platform/process-group.test.ts` fails on the base commit too.
Chromium tests need the installed browser cache: `PLAYWRIGHT_BROWSERS_PATH=$HOME/Library/Caches/ms-playwright npx vitest run .chromium.test`
(the test setup moves HOME, so the default cache is not found).

### Stage 3: linked

- [x] **3.1 Newer-version hint** in both directions from the lineage note. Runtime half done: copies index and
      `lineageFacts` on the listings (`9192ce83f`…`75c9adb46`); the client hint is open. Client half: `0fe8d9c47`…`f11412f72` (chip states, "Disconnect", D2: one back to all
      designs in the preview bar, Tauri chip checks the app folder).
- [x] **3.2 Take over** as a three-way merge (model: `whiteboard/whiteboard-merge3.ts`): one-sided
      changes pass, real conflicts ask "Which version do you want to keep?", result is a version. (`4ec7f11fb`…`db8f7ead1` runtime with a per-page base snapshot and
      `design-merge3.ts`; `871317be7`…`14feb1ffe` sheet in both clients. Open: no thumbnails of the
      other side in the sheet yet; moved elements show as remove plus add.)
- [x] **3.3 Delta hand-off to code:** `HANDOFF.md` names what changed since the last hand-off. (`8e9ea7f14`.)
- [x] **3.4 Drift with an action:** "Your app has new colors · Update pages" runs a design job. (`b0a2e06ef`, `341e47ae8`, `f11412f72`: job kind `restyle`.)
- [x] **3.5 Board flows:** arrow element in the board format (derived from links for websites),
      present along a flow, source and app tiles. (`b033da70f`…`bf8c70f24`. Flows are connectors with `anchor` / `derived`.)
- [x] **3.6 Compare a mockup with the running route** in the code Canvas (`compare_to` exists).
      (`d0d5c6c15`…`748c5186e`. Loopback addresses load directly, other hosts ask first, metadata and
      link-local addresses are refused. Open: differences are not clickable, the probe gives no selector.)

## Where this stands

All packages of stages 1 to 3 are on `main`. Last full verification: typecheck, format:check, the
full Tauri suite, the full Swift suite and the Node suite with the Chromium tests (reds were the
known load or environment failures outside this work, each green in isolation, except
`platform/process-group.test.ts`, which fails on the base commit too).

Not verified anywhere yet:

- A click-through of the Mac app and of the Tauri app with real designs (the Tauri browser fixture
  has no pages).
- The Companion's XCTest suite and screens (no iOS simulator runtime on the build Mac).
- The acceptance tasks below with users.

Known open points, each small: thumbnails of the other side in the take-over sheet; image-specific
controls on the selection card; slide titles of an imported PowerPoint are not headings; the Tauri
native macOS menu has no View items; Mac-only "Open in window" and Quick Look (C3, C22); Tauri
shortcut rebinding (S3); the design provenance chip opens the design, not the page.

### Stage 4: the element itself

- [x] **4.1 No turn on open.** "Open in Design" sends no first message of its own; the design summary
      line names where the page came from (`design.origin`).
- [x] **4.2 Select without a tool.** The Design preview runs the page agent's sticky edit mode: hover
      outlines, a click selects, a click on empty page deselects, Esc clears; with nothing selected the
      page keeps its keys. The Canvas keeps its one-shot Select (its pages are live). Lines with inline
      markup are typed as text runs (`{kind: "text", selector, runs}`).
- [x] **4.3 Selection bar on the element.** Tier 2 moves from the panel to a bar over the element: size,
      Bold, color, alignment, one sentence, Comment, "…" (More, Add to message). Same bar on Canvas
      pages whose kind has `edit`. The panel shows all fields of the element, without tabs.
- [x] **4.4 One save model.** No Keep / Revert all / Apply / Save: drafts preview live and flush as one
      version when the user rests, the selection ends or the page changes; ⌘Z drops unwritten drafts
      first. The discard dialogs are gone. Typed text stays shown until the written page reloads.

- [x] **4.5 The page is the surface.** Hover and a click name what the user sees (`page-pointing.ts`):
      empty slide area outlines nothing and deselects, an invisible box hands over to its painted
      ancestor; no hover under the floating bar or off the page. Drag, spacing and size handles work
      on the selection. Enter or Tab ends typing and writes at once (`textDone`). The page panel starts
      closed (titlebar toggle), the floating bar shows only while it is closed, Comments sit in "…".
      The slide strip reorders by drag, several slides at once with Cmd/Shift (`reorder` `with`); the
      slide sorter is gone. Quitting waits for the last write.

### Stage 5: one grammar with the browser pane

Findings behind this stage (code, `packages/swift-gui`): the selection bar hides while the page panel
is open and the panel shows the selection only through the bar's own "More", so an open panel leaves
a pick without any control; Comments and History sit in "…"; the page controls exist as a bar
popover and in the panel; the panel toggle lives in the titlebar; the bar is lower than the browser
pane's header and orders its buttons differently.

Decisions:

- **Same zones, same order as the browser pane header:** history (back, undo, redo), place (the page
  field), mode, view (device, present), Share, "…", window (fill, panel toggle). Same height and
  controls as the browser header.
- **One visible mode switch:** Edit (default), Comment, Operate. It sits where the browser pane has
  its page-mode control and uses the same segmented control. Changing the mode never sends anything.
- **One route per intent on an element:** the sentence field on the element changes it now; a
  comment only notes; the chat is for the conversation. The picked element is the chat's context
  without a step of its own.
- **A click selects, a double-click or Enter types.** Typing ends as before (Enter, Tab, Esc, a
  click elsewhere).
- **The panel has three fixed tabs:** Change, Comments, History. "Change" follows the selection: the
  picked element's fields, else the page. The bar on the element stays whatever the panel shows.
- **Nothing is offered twice.** Page controls live in the panel only; the design system is one row
  with "Change…" that opens the switcher.

Packages:

- [x] **5.1 Bar grammar.** `bars["design.preview"]`: back, undo, redo; the page menu drawn as a
      field that takes the free width; mode switch (5.2); device; present; Share; "…"; fill; panel
      toggle (Mac: out of the titlebar). `design.controls` leaves the bar. Height and button spec of
      the browser header. Fold order: the modes lose their words first, then device and present move
      into "…"; undo, redo, mode, Share and the panel toggle never fold.
- [x] **5.2 Modes.** Edit is today's sticky pick. Comment: a click on an element opens the comment
      form for it. Operate: the page agent's mode `none`, the page gets pointer and keys. One mode
      per open design, back to Edit when another page is shown. Keys V, C, B while no text field has
      focus.
- [x] **5.3 Selection.** The selection bar shows for every pick, panel open or not. Its sentence
      field carries the accent and names Mokun; Comment has its word; "More" and "Add to message"
      leave "…". While an element is picked the chat composer shows it as a reference chip; it is
      admitted when the message is sent and gone when the pick ends. Text is typed after a
      double-click or Enter (`design-preview-agent/inline-text.ts`), the hover label says so.
- [x] **5.4 Panel.** Tabs Change, Comments · N, History; Comments and History leave "…". Change
      without a pick: page controls first, then the page's colors as swatches, the full token list
      behind "All colors and sizes · N", then the design system as one row with "Change…". Change
      with a pick: element name and text excerpt, sections Text, Color, Spacing, and "More" (corner
      radius, gap, layout) closed. Open by default when the page keeps the preview's standard width
      beside it, else closed and overlaying on demand; remembered per design.
- [x] **5.5 Comments note.** The comment form only notes (Enter). Notes go to Mokun from the panel
      ("Hand N notes to Mokun") or one by one from their card.
- [x] **5.6 Deck and film in the page field.** A deck shows the slide's title, "Slide n of N" and
      previous/next in the field; a film shows scene and time. Comments on a film show as markers on
      the scrubber and seek on click. Deck notes toggle moves from the bar to "…".
- [x] **5.7 Mokun at work on the element.** While a sentence or a note is being applied the element
      carries "Mokun is changing …" with Cancel; afterwards "Changed by Mokun" with "View before"
      and "Undo" until the next click. History rows name who changed what where the runtime has it.
      Runtime provisions (clients build on these; nothing else is needed): the job is the
      `requestDesignAction` `quickEdit` call itself, so the client keeps the picks' selectors and shows
      "Mokun is changing …" while the call is open; aborting the call is Cancel (no write, no turn
      follows); the answer carries `runId` (the run that wrote it) or `fellBack: true`, after which the
      job is an ordinary turn (`generating`, `cancel`) whose page writes show up as `source: "model"`
      entries of `designPageHistory`. "View before" is the preview route with `?version=<runId>`,
      "Undo" is `undoDesignPage { expectedId: runId }` (several runs: `restoreDesignPageVersion` of the
      first one). `listDesignPageVersions` entries carry `by` (`user` | `mokun`) and `kind`.
- [x] **5.8 Element kinds.** The bar's left group follows the pick: text (size, bold, color,
      alignment), box (background, corner radius, padding), image (replace, fit, alt text), several
      (align, distribute, color). The collect chip for several elements becomes this bar.
      Runtime provisions: an edit `picked` message carries `image` for an `<img>` or `<picture>` (the
      img's `selector`, `src`, `alt` when present, computed `objectFit`, `srcset`, `inPicture`);
      `editDesignPage` takes `image` (replace with an `attach`ed file, stored as `images/<name>` beside
      the page), `attribute` (`alt`) and a `style` edit of `object-fit`.

Stage 5 is on `main` in both clients: page agent typing rule `9ab875612`; 5.1 and 5.2 `61c823dad`; 5.3,
5.5 and the text, box and several part of 5.8 `bb6701bf9`; 5.4 `b8e5c6f35`; 5.6 `d4e550853`; runtime for
5.7 and 5.8 `4a9710eb2`; 5.7 and the image part of 5.8 `2e8c880aa`. Verified by the suites named in
those commits; not yet clicked through in a running app, and not run against the acceptance tasks.

Open after stage 5:

- The fold widths of the bar (640, 700, 840, 960) are estimates; check them in both apps.
- The panel opens by default only when the preview row is at least the panel's width plus 560 wide.
- The page agent reports one selection box. A "Mokun is changing" tag whose element is no longer the
  selection stays where it was picked (Mac) or moves to a list at the foot of the page (Tauri), and a
  bar for several elements sits at the first one.
- The agent sends nothing when typing starts, so the "Double-click to edit the text" hint hides at the
  first typed change, not at the double-click.
- In Operate mode the page owns the keys, so V, C and B need the mouse or focus outside the page.
- Tauri: a cancel that reaches the shell before the request is registered does not stop the runtime's
  write (the answer is dropped). Replacing an image goes through an inline upload and its size limit.
- A deck's "new slide" and a film's scene blocks on the timeline, an image crop, duplicate, delete
  and "select parent" on the bar are not built; they need page-agent or runtime work first.
- `bars.slots` still lists `history`, which no bar uses now.

The browser-build
journey (`apps/tauri-gui/journeys/specs/design.journey.ts`) checks 4.1; on-page editing needs the
packaged app, since the browser build renders no HTML preview.

## Acceptance

Eight tasks, run on Mac and Tauri at three window widths, with keyboard and VoiceOver, by five people
without a technical background. A task passes when four of five finish it without asking.

1. Make the heading of a chat page larger (target: 2 steps).
2. Find a page's controls (target: visible in the bar).
3. Refine a chat page in Design and bring it back (target: 4 steps, one page, nothing lost).
4. Continue after a detour to the chat on the Mac (target: 0 steps).
5. Export a mockup from the Code tab (target: 2 steps).
6. Merge a page changed on both sides (target: no data loss, undoable).
7. Compare three variants of a page and continue with one (target: 2 steps).
8. All of the above with the keyboard only.
