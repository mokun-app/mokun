# Mokun terminal client

A presentation client for the code runtime, built on pi-tui. It reuses the desktop client's
view models and holds no agent logic.

```bash
mokun                # work in this folder
mokun -c             # open its last chat
mokun --help         # folder, model, mode, first message
mokun -p "…"         # answer once without a screen
```

The app installs that command (`docs/Code-Map.md`, `terminal-command.ts`). In a checkout:

```bash
npm run build && npm run tui:build
node packages/host/dist/bin.js
```

It takes the runtime of that folder from `mokun runtime ensure`: the running one, or a shared one
that is started. Quitting only closes the connection; a shared runtime ends by itself once no client
and no work is left.

## Beside the desktop app

The client attaches to a runtime that is already running. A runtime that lists `views` in
`/health` gives this terminal its own focused chat; with an older one the status line says the
chat is shared with the app.

Escape on a permission question only closes the box; the run keeps waiting, and `/answer` brings
it back. Pressed just as the box appears, it still means the run and stops it. _Deny with a reason_ denies and lets the text into the running turn. Text typed while a box
opens by itself belongs to the input: the box steps aside and comes back once the input is empty
again. A finished plan opens by itself in the same way; `/plan` brings it back. Its steps stand below
_Approve and start_, ticked: space or enter unticks one, and an approval leaves it out.

`/permissions` lists the permission rules and, below them, what was answered with _Always allow_
in this project and in every project; ctrl+d takes either back after a question, and ctrl+n adds a
rule or allows a command in this project.

## The chat

A group of steps is one line; a click opens it, a second click opens a step in it, and ctrl+o opens
everything. Which steps form a group, and what the line says, comes from the desktop client's
modules (`src/ui/rail-group.ts` only draws them). Thoughts are shown in opened groups only.
Columns, margins and bands are in `src/ui/grid.ts`.

A sub-agent opens like a chat of its own (`src/commands/agent-chat.ts`): its steps, thoughts and
texts, drawn by the same transcript. The box reads that chat once per second while the agent works
and stays at the end until it is scrolled up.

A draft stays with its chat, ctrl+c keeps the cleared text in the prompt's history, and escape
twice on an empty prompt opens `/rewind`. Arrow up also reaches what was sent in the project's
latest chats (`recallPrompts` in `src/session.ts`). `/clear`, `/resume` and `/cost` are second names of
`/new`, `/sessions` and `/usage`. `/copy` puts the last answer in the clipboard, `/export [html or
file]` writes the chat to the download folder or the named file, and leaving prints the command that opens this chat again.

`!command` runs in the project folder; enter then adds its output to the message, escape drops it.
Text typed while its box is open goes to the prompt: the box of a finished command closes, that of a
running one comes back once the prompt is empty (`src/shell.ts`). `/find` opens the search of
ctrl+shift+f, which many terminals cannot tell from ctrl+f.

Messages sent while a run works wait above the input (`src/ui/queue.ts`), each with _Send now_,
_Edit_ and _✕_. Enter with nothing typed sends the oldest one now: the agent reads it after its
current step. Arrow up on an empty prompt takes the last one back to change it. `/queue` lists all of
them and stays open while they are sent or removed.

`/tasks` lists the commands the running answer waits for, then those beside the chat; ctrl+d stops
the highlighted one, and the answer goes on without it. Ctrl+c on an empty prompt asks for a second
press to quit and names the chats, commands and downloads that go on without this client.

Shift+tab goes round Accept edits, Plan and Ask; Full auto is chosen in the command list.

A file joins a message with `/attach`, with ctrl+v from the clipboard, or by dropping it on the
terminal; a dropped text file of the project is named in the message (`@path`) instead. An attached
picture is shown above the input where the terminal can show it.

What the runtime asks stands in the input's place (`src/boxes.ts`), so that the chat stays readable;
everything else opens over the screen. Every list takes the mouse: pointing highlights, a click
chooses, the wheel moves.

## In herdr

Inside a [herdr](https://herdr.dev) pane (`HERDR_ENV=1`) `src/herdr.ts` runs `herdr pane report-agent`
whenever the focused chat starts working, waits for the person or is ready, and `release-agent` on
quitting. One report is on its way at a time and only the latest state follows it; a herdr that does
not answer changes nothing.

## Look

Colours are worked out from the ground and text colour the terminal reports (`src/ui/scheme.ts`)
and move until they read; `scheme.test.ts` holds the contrast on widespread themes. A terminal that
reports nothing gets no grounds. The wordmark is a picture where the terminal shows pictures and
braille dots elsewhere; run `node apps/tui/scripts/wordmark.mjs` after the logo changes.

## Trying it without a real model

`test/fake-model.mjs <port>` is a scripted OpenAI-compatible stand-in (the words `demo`, `askme`,
`crew` and `ponder` pick a turn). `source test/env.sh <dir>` points an isolated `HOME` at it.
`test/drive.mjs <cols> <rows> <steps.json>` runs the client in a pseudo-terminal and prints the
screens; with `SHOTS=<dir>` it writes HTML that `test/shot.mjs <dir>` renders to PNG.

## Desk pet

`/pet` shows the desktop's cup above the input, on terminals that can show pictures (iTerm2,
Ghostty, Kitty, WezTerm, Warp; not under tmux). Its pictures are rendered ahead of time from the
desktop's art: run `node apps/tui/scripts/pet-frames.mjs` after that art changes.
