# Design

The **Design** tab is for making and refining visual work: websites, decks, motion pages, mockups and boards. It runs on the same runtime as Chat, so a design has chats, models and approvals like a chat project, but no memory of its own. Switch to it with the **Design** button or **⌘3**. Returning to the tab reopens the design you left, and the sidebar is open the first time you visit (on Tauri the sidebar choice is remembered for the session only).

### Overview and sidebar

The overview ("What should we create?") has three tabs: **Designs**, **Design systems** and **Templates**. Describe what you want or pick a starting point, and the first page appears beside the chat while it is written. Three steps show how far it is (**Getting ready**, **Building the page** or **Changing the page**, **Checking it**), with what Mokun does right now and the time so far; once the page is up they move into a slim strip above it. Designs can be starred (starred ones come first), renamed, duplicated and deleted.

Designs live in **projects**: a project groups designs that share a design system and its sources. The sidebar lists the projects with their designs, and **Loose designs** below them. **New design** starts one; a design moves to another project from its menu. Deleting a project keeps its designs as loose designs. A chat project in the Chat tab is a different thing: it holds chats and files, not designs.

### The preview bar

An open design shows its pages in a native preview under one bar. In order: **Undo** and **Redo**, the **page field** (the variant menu: the design's pages, **Board**, **Combine with…**, **Second version…**, **Compare with…**), the mode switch (**Edit page** / **Comment** / **Try it**), the device control (**Fit window**, **Phone**, **Tablet**, **Desktop**; not for decks, documents and other fixed canvases), the zoom menu, **Present**, and **Export** as the one filled button; **⋯** holds Notes (decks), adding the page to the library, the two ways to keep working and Reload, and the right edge has the fill-the-pane button and the page panel. Edit, Export and Present wait until the first page is written. In narrow windows the mode labels drop first, then the button labels, then the device choices move into the zoom menu, then Present and zoom fold into **⋯**.

**Export** saves the page as a file, each format saying what it is for: PDF, image, a single HTML file, a folder as ZIP, PowerPoint for a deck, and video or GIF for pages that move.

**Keep working in Mokun** (in **⋯**): **In a chat project…** adds a copy of the design to a chat project's library (adding it again replaces the copy); when it is done, **Show Page** takes you to the Chat tab with that page open in the Canvas. **Have it built as an app…** asks for a code folder, writes the design, its design system and a `HANDOFF.md` into it, then switches to the Code tab on that folder with the request ready in the composer.

Choosing a page under **Combine with…** asks first; **Combine** then makes a new page out of the two, and both stay as they are.

**Second version…** asks what should be different (**Layout**, **Colors**, **Type** or **Surprise me**) and writes another version while the page you see stays. **Compare with…**, or **Compare** on the notice that the new version is ready, shows two pages side by side that scroll and turn slides together; **Continue with this one** picks one, and nothing is deleted.

### Selecting and changing an element

In **Edit page** mode a click on the page selects an element (Shift-click collects several) and a bar follows it with a **Change it with one sentence** field and **Ask Mokun**; **Apply** changes the selection. The sentence is answered without a full turn, and Mokun falls back to a normal chat turn when it cannot. **Comment** mode places a note instead (see _Comments_); **Try it** lets the page react to clicks as it would in a browser.

When the page holds other elements like the selected one, **Apply changes to** in the **Change** tab sends your style changes to **Only this one** or to all of them, outlined on the page; elements set differently keep their own look.

### Page panel, controls and versions

The **Page** panel holds the page's own colors and sizes and the design system the design follows; a new design system applies from the next change on. A page that declares its own controls shows them in the same panel. The **History** panel lists the page's versions: **Show** one to look at it, **Restore** to go back. **Undo** and **Redo** in the bar step through the changes of the shown page, yours and the model's alike, and wait while the chat is running. Leaving the tab or switching designs with an unsaved edit asks first.

### Present

**Present** shows the page full screen; **Present all variants** steps through the variants with ← →. A deck turns its slides with ← → and has a presenter view with the speaker notes. On the Mac, Present opens its own window; on Tauri it opens inside the preview.

A deck page has its slide strip beside the page: a click goes to the slide, and dragging a slide onto another (or Move up / Move down, Alt+↑ / Alt+↓ on Tauri) reorders it. Each move is one saved, undoable change.

### Board

The variant menu's **Board** shows the design's pages together on one whiteboard. A page can be kept off the board; the board says how many pages no longer exist or did not fit. A design opens where its content says: one deck on its slides (strip on the left), one page large, one film with its timeline, and a website of several pages, several variants or several different things on the board (the runtime names each folder's kind in the preview listing; both clients read the same table). Double-click a page to zoom into it: the live page grows out of its tile over the board, which stays where it was underneath; it grows once the page has painted, with the tile's picture standing in until then, and the page is not reloaded by zooming in and out again. The path at the top ("‹ Design › Page") and **Esc** zoom back out to the board with its position and selection unchanged; the path also opens the board from a design's preview. While a page is zoomed into it owns the mouse and the keys; with reduced motion the zoom is a cross-fade. Arrows between pages are the design's flows: draw one from a tile's edge dot to another tile; for a website the board draws a dashed, quiet arrow for every real link between its pages, kept true to the links (touch one, or draw the same pair, and it is yours). **Present all variants** starts at the shown page and follows the arrows, then goes on at the next tile in reading order.

### Comments

**Comment** mode places a note on an element (on a deck or a motion page it also remembers the slide or the second). Notes stay with the page. **Ask Mokun to change** (Return) saves the comment and sends it as a request; **Save as note** only keeps it with the page's comments; **Ask in chat** references the element in your next message instead; **Hand N notes to Mokun** sends every open note to the chat as one message, each with its element attached; **Send this comment to Mokun** (or **again**) sends one. The Canvas of a chat page has the same comments and versions; a code mockup has comments and versions only. A code mockup's **…** menu also has **Compare with the running app**: give the address of the running route (for example `http://localhost:5173/pricing`, or pick one used before in this workspace) and Mokun shows the mockup and the app side by side at the Canvas's device, with what differs in plain words. A host that is not on your computer is asked about first; nothing on the page changes.

### Moving a page between surfaces

A page made in a chat, or a mockup in Code mode, can be refined in Design with **Open in Design**: in the Canvas header, on a file card, in the inspector, and in Code mode on an HTML row of the file explorer. One dialog asks which project it goes into (or **New project…**), and nothing happens until you confirm. If the page already came from a design, Mokun says so and offers **Open the existing design** or **Create another**. The new design's first chat starts on the copy.

Every move between surfaces (Open in Design, **In a chat project…**, **Have it built as an app…**) makes a copy. Changes on one side do not reach the other by themselves, and comments and version history stay behind. A copy's chip says where it came from; when the other side has a newer version it reads **Newer version in … · View**, and View opens a sheet: with no overlap, **Take over** / **Not now**; when both sides changed the same element it asks **Which version do you want to keep?** (**From …**, **Yours**, **Keep both**, and **Details per element** to decide one at a time). What you choose becomes a new version of the page that **Undo** takes back; **Keep both** also opens the other side's page as a variant. The chip's menu has **Show the original** and **Disconnect**.
