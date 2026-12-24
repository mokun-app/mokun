# Right inspector

Click the inspector button or press **⌥⌘I** to open the right inspector column (320 pt by default, resizable).

**Code mode:** **Files** (explorer: new file/folder, rename, duplicate, delete with Undo, Reveal in Finder, Mention in Chat), **Changes** (when the folder is a git repo) and **Run log**. The bottom **Terminal** drawer is the interactive PTY (tabbed). Its tabs, each named after its project folder, and their shells stay open across project and mode switches, and a project is not put to sleep while you use a terminal in it (on Linux and Windows: while any terminal is open in it). The inspector Run log lists agent `shell_*` output from the transcript.

**Chat mode:**

- **Overview** — the chat's plan progress, the files it created or you uploaded (including skill output), the project library, and the web sources it read
- **Run log** — when a working folder is set or the transcript has `shell_*` rows. Not a PTY.
- **Canvas** — a dedicated column between chat and the inspector (sidebar · chat · canvas · inspector). Opens from the Overview, a chat file card, or when a new HTML artifact is created. Close returns to the normal layout; **Fill the window** (View menu; **Show the chat** to undo) fills the middle (chat hidden, inspector stays; Esc exits). Too-narrow windows expand automatically. The canvas is a floating card whose header lines up with the inspector's: file name with a switcher when the chat has several canvases, then the page's own bar: Preview ↔ Source, **Select an element**, mobile width and zoom, **Share** (the page as PDF, PNG or HTML under **Save as file**) and **Open in Design** as its main button; Present, Changes, Review and Reload fold into **⋯** in narrow columns. **Open in Design** shows for any HTML page Mokun can copy into a design, a code mockup included. In Code mode the same Canvas shows a repo page or a mockup from `.mokun/mockups/`; a mockup shares as PDF, PNG or HTML (no zip or deck formats). Open in window is Mac-only.
