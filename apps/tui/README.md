# Mokun terminal client (prototype)

A presentation client for the code runtime, built on pi-tui. It reuses the desktop client's
view models and holds no agent logic.

```bash
npm run build && node apps/tui/build.mjs
node apps/tui/dist/main.mjs /path/to/project
```

It takes the runtime of that folder from `mokun runtime ensure`: the running one, or a shared one
that is started. Quitting only closes the connection; a shared runtime ends by itself once no client
and no work is left.

## Beside the desktop app

The client attaches to a runtime that is already running. A runtime that lists `views` in
`/health` gives this terminal its own focused chat; with an older one the status line says the
chat is shared with the app.

Escape on a permission question only closes the box; the run keeps waiting, and `/answer` brings
it back.

## Trying it without a real model

`test/fake-model.mjs <port>` is a scripted OpenAI-compatible stand-in (the words `demo`, `askme`
and `crew` pick a turn). `source test/env.sh <dir>` points an isolated `HOME` at it.
`test/drive.mjs <cols> <rows> <steps.json>` runs the client in a pseudo-terminal and prints the
screens; with `SHOTS=<dir>` it writes HTML that `test/shot.mjs <dir>` renders to PNG.

## Desk pet

`/pet` shows the desktop's cup above the input, on terminals that can show pictures (iTerm2,
Ghostty, Kitty, WezTerm, Warp; not under tmux). Its pictures are rendered ahead of time from the
desktop's art: run `node apps/tui/scripts/pet-frames.mjs` after that art changes.
