# Layout

The window supports sizes from **640 × 600 points** upward, including tiling and
full screen. Supporting columns collapse before the primary content becomes too
narrow; sidebar buttons keep navigation and the inspector accessible in compact
windows. The inspector button and **⌘⌥I** show a docked inspector when it fits, or
open a compact popover otherwise. Resizing does not overwrite the saved inspector
preference.

The code editor and chat Canvas fill the main area when there is insufficient
space to show them beside the transcript. Close the editor/Canvas to return to
chat; resizing wider restores the split. The transcript stays mounted through
these changes. Settings replaces its category sidebar with a category menu and
search field in narrow panes. Composer controls wrap to two rows when needed,
and the terminal's displayed height is capped to leave space for conversation.

One resolver decides the columns (`Views/MainShellLayout.swift`, asserted against
`contracts/shell-layout.json`), following Apple's [window guidance](https://developer.apple.com/design/human-interface-guidelines/windows)
and [inspector guidance](https://developer.apple.com/videos/play/wwdc2023/10161/).

```
┌─────────────────┬──────────────────────────────────────────────────────┐
│   Sidebar       │  Detail pane        [ Code | Chat | Design ]         │
│                 │                                                      │
│  + New chat     │  Message timeline                                    │
│  Search         │  · user messages (right)                             │
│  Library        │  · assistant answers (markdown)                      │
│  Automations    │  · turn steps (collapsible rail)                     │
│  Skills & Plugins│ · sub-agent runs, files changed, created files      │
│  Connectors     │                                                      │
│  Projects       │                                                      │
│   (chats under  │                                                      │
│   each; pinned  │  ┌── Composer ──────────────────────────────────┐   │
│   first)        │  │  approval / question bars when pending        │   │
│  Archive        │  │  [text field …]                               │   │
│  ───────────    │  │  [+] model · thinking · mode · ◔ context  [⏎] │   │
│  Settings    ⚙  │  └──────────────────────────────────────────────┘   │
└─────────────────┴──────────────────────────────────────────────────────┘
```

The **Library** row exists in Chat mode only; Code mode starts with **Automations**. **Automations**, **Skills & Plugins** and **Connectors** open their page in the main area on both tabs, like Library; Skills and Connectors there speak for the app, whichever project is open. In **Chat mode**, opening an HTML artifact or whiteboard adds a Canvas column between the transcript and the inspector: sidebar · chat · canvas · inspector. Full screen Canvas fills the middle; Close restores the layout above.
