# Keyboard shortcuts

App shortcuts are remappable in Settings → **Keyboard** (Help → **Keyboard shortcuts…**); system edit shortcuts stay fixed.

| Shortcut             | Action                                                                        |
| -------------------- | ----------------------------------------------------------------------------- |
| **Return**           | Send message                                                                  |
| **Shift+Return**     | New line in the composer                                                      |
| **⌘,**               | Settings                                                                      |
| **⌘N**               | New chat                                                                      |
| **⇧⌘N**              | New incognito chat                                                            |
| **⌘O**               | Open folder                                                                   |
| **⌘K**               | Search                                                                        |
| **⌘L**               | Focus composer; from the code editor with the selected lines                  |
| **⇧⌘M**              | Choose a model and its thinking level                                         |
| **⌘.**               | Stop generation                                                               |
| **⌘F**               | Find in the open thread                                                       |
| **↑ / ↓**            | Earlier sent messages, in an empty composer                                   |
| **Page Up / Down**   | Scroll the chat; **Home / End** go to its start and end in an empty composer  |
| **⌘⇧F**              | Find in chats; in Code mode, search in files                                  |
| **⌘P**               | Go to File (Code mode)                                                        |
| **⌘W**               | Close the open file in the editor; with none open, the window                 |
| **⌘`**               | Show / hide terminal (Code mode)                                              |
| **⇧⌘D**              | Show / hide the changes beside the chat (Code mode)                           |
| **⌃⌘S**              | Toggle sidebar                                                                |
| **⌥⌘I**              | Toggle inspector                                                              |
| **⌘1 / ⌘2 / ⌘3**     | Switch to Code / Chat / Design (View menu)                                    |
| **⇧⌘1**              | Go to chat (close Settings or a project's home)                               |
| **Return / A / Esc** | Allow / Always / Deny on the approval card                                    |
| **Esc**              | Dismiss autocomplete, end an edit, then stop the run; exit Canvas full screen |
| **⇧Tab**             | Next approval mode (in the message field)                                     |

### Design viewers

One table for the four places a design page is shown: the **Design preview** (Design tab), the chat **Canvas** page view, **Present** (with the presenter view for a deck) and the **board** (all variants on the whiteboard editor). The page agent (`design-preview-agent`) reads the keys typed into the page itself, the pane reads the ones typed on its chrome; both use the same chord tables (`zoomKeyOf` in the agent protocol, `APP_SHORTCUTS` / `historyKeyOf`), so a key means the same step wherever the focus is. ⌘ is Ctrl on Windows and Linux.

| Key              | Design preview                                                                                                                                                          | Canvas page view                                                                           | Present / presenter view                                                                                                    | Board                                                                                                    |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| **⌘Z / ⇧⌘Z**     | Undo / redo the shown page's history (Windows also Ctrl+Y); not in a text field                                                                                         | Same, while the Canvas is the visible companion (chat surface)                             | Tauri: as in the preview. Mac: Present is its own window, no history                                                        | The board editor's own; never the page behind it (a page zoomed into from the board has its own history) |
| **⌘+ / ⌘− / ⌘0** | Zoom in / out / 100 %; **⌘9** fits the pane                                                                                                                             | Same                                                                                       | Tauri: as in the preview (inside the frame). Mac: none                                                                      | The editor's own (⌘= / ⌘− zoom, ⌘0 100 %, ⌘1 fit)                                                        |
| **← / →**        | The page's own (scroll, a deck turns its slides when the page has the focus)                                                                                            | Same; the slide bar under a deck has Previous / Next                                       | Previous / next variant; a deck with no other variant, and the presenter view, turn the slides (also Space, Page Up / Down) | Nudges the selection                                                                                     |
| **Esc**          | One layer at a time: Present, select mode or card, Fine-tune, History, then (over the board) the zoom back to the board, then the board; then leaves the expanded state | A select mode or its card, History; then leaves the expanded state, then closes the Canvas | Leaves the presenter view, then ends Present                                                                                | The editor's current layer; with none left, closes the board                                             |

Where focus matters. On Tauri the frame keeps its keys, so Esc and the zoom chords typed into the page reach the host as page-agent messages (a `postMessage` from the frame); that is why they still work after a click into the page. Esc typed into the page ends Present and leaves the expanded state but never closes the Canvas (the page may use the key). On Tauri the zoom chords also work on the pane's own chrome (toolbar, bar) but not elsewhere in the window. On Mac the page agent reports the same Esc (`escape` with no mode on) and the pane closes its layers from it (Design preview: select card or mode, floating card, over the board the zoom back to it and then the board, then the expanded state; Canvas: select mode or comment card, floating card, then the expanded state, never the Canvas); while the page has the focus the pane's own Escape stays out of it, so one key closes one layer. On Mac ⌘+ / ⌘− / ⌘0 are the View menu's **text size** commands and **Fit** (⌘9) is the page's alone; ⌘Z / ⇧⌘Z are the Edit menu's Undo / Redo. All of them ask `DesignViewerFocus` first: a viewer is in focus when its page has the first responder or the last click landed on its pane (chrome included) and no text field is being edited, and then the commands zoom that page or step its history (the same gates: nothing to step, chat running, earlier version shown); in a text field, the chat or any other pane they stay the menu's own (chat text size, the field's undo). Present (its own window) and the board are not viewers on Mac.
