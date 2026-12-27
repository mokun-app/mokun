# Mokun terminal client (prototype)

A presentation client for the code runtime, built on pi-tui. It reuses the desktop client's
view models and holds no agent logic.

```bash
npm run build && node apps/tui/build.mjs
node apps/tui/dist/main.mjs /path/to/project
```

It attaches to a running runtime for that folder, otherwise it starts one and stops it on exit.

## Trying it without a real model

`test/fake-model.mjs <port>` is a scripted OpenAI-compatible stand-in (the words `demo`, `askme`
and `crew` pick a turn). `source test/env.sh <dir>` points an isolated `HOME` at it.
`test/drive.mjs <cols> <rows> <steps.json>` runs the client in a pseudo-terminal and prints the
screens; with `SHOTS=<dir>` it writes HTML that `test/shot.mjs <dir>` renders to PNG.
