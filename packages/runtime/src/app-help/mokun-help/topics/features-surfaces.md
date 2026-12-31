# Surfaces

Mokun has three app surfaces: Code and Chat (selected at launch or via the welcome screen) and Design, a client tab over the chat runtime. ⌘1 / ⌘2 / ⌘3 switch between them:

| Surface       | Workspace                        | Primary use                                                                                           |
| ------------- | -------------------------------- | ----------------------------------------------------------------------------------------------------- |
| **Code mode** | Required — opens a repo folder   | Autonomous coding agent: read, edit, shell, git, verify                                               |
| **Chat mode** | Optional — uses chat storage     | Thinking, writing, research, documents, HTML artifacts — no repo required                             |
| **Design**    | None — designs are chat projects | Websites, decks, motion pages and boards: preview, element edits, comments, versions, Present, Export |

**Code mode** exposes: file explorer + code editor with quick open, terminal drawer, right inspector (Files / Uncommitted files when the folder is a git repo / Run log), the branch's commits in the Changes column (search, ask about one, undo one in a new commit), checkpoint restore on messages, coding tool surface (read/edit/shell/git/verify; HTML artifacts and Office files are chat-mode), project-scoped MCP.

**Chat mode** exposes: chat projects, a working folder per chat, regenerate (last turn), edit and fork from earlier turns, Find in thread, session export, inspector (Overview — plan progress, created and uploaded files, cited sources — plus Run log when a working folder is attached or the chat ran shell commands), a Canvas column beside chat for live HTML artifacts, artifact creation, document attachments, project knowledge — without code-tool noise.

**Design** exposes: designs grouped in projects that share a design system, the steps of a page while it is made, a live preview bar (variants, a second version, comparing two side by side, select, comments, controls, device, undo, Present, Notes) with Export as its one primary action (the page as a file), Keep working in Mokun in its overflow (a chat project or a code folder), a selection card (Change / Comment, for one element or all alike), the page panel and history, a board of all pages, and Open in Design from the chat Canvas, file cards and code mockups. Every move between surfaces is a copy. See GUI Guide — Design.

All surfaces share thinking controls from the live model catalog (composer + Settings) and the Skills / MCP composer pickers. Several chats run at once in one runtime: switching chats focuses, it never cancels a running one.

Clients: the macOS app (`packages/swift-gui`), an iPhone companion (`packages/ios-gui`), and a Windows / Linux desktop client (`apps/tauri-gui`; it follows the Mac app) and a terminal client for Code mode (`apps/tui`), over the same runtime.

See GUI Guide — layout and `packages/swift-gui/Mokun/App/SurfaceModeCapabilities.swift`.
