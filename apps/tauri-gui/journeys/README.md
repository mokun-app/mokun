# Tauri user journeys (real runtime, scripted model)

Short browser tests of what a user sees, run against a **real** `mokun gui run`
runtime. They exist because `tauri-driver` does not run on macOS (see
`e2e/README.md`); they do not replace the packaged-app E2E.

How it is wired:

- `fixtures/stub-provider.ts` — a scripted OpenAI-compatible server (streaming and
  non-streaming). A journey passes a `script(request) => reply`; replies are text and/or
  tool calls (`request_user_input`, `list_sessions`, ...), optionally delayed.
- `fixtures/world.ts` — per journey file: stub + runtime on a throw-away `HOME`
  (`MOKUN_INERT=1`, `MOKUN_WS_QUERY_TOKEN=1`; your Mokun data dir is never touched) + a
  Chromium page. Provider settings are seeded into the temp config dir.
- `spa/boot.tsx` — the product `AppRoot` on `createHttpWsTransport`; the window's folder
  and tab come from the localStorage keys the product itself writes (seeded by the world).
  `&platform=windows|linux` on the page URL renders that platform's chrome and shortcuts
  (default: the macOS presentation).
- `fixtures/global-setup.ts` — one Vite dev server on a free port for all files.

Run (needs `npm run build` of `packages/host` once so `packages/host/dist/bin.js` is current,
and Playwright's Chromium installed):

```bash
npm run tauri:journeys                       # from the repo root
npm --prefix apps/tauri-gui run journeys -- chat   # one file
npm --prefix apps/tauri-gui run journeys:typecheck
```

Not part of `npm test` (about a minute, spawns a runtime per file). Runner is vitest with the
`playwright` library; there is no `@playwright/test`, so "fixme" is `it.fails` (a known product
bug the journey asserts; it flips red when the bug is fixed, then drop `.fails`) or `it.todo`
(none of the journeys uses `it.fails` today).

| Journey                                             | File                          | State                                                                          |
| --------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------ |
| 1 send, streamed answer, session in sidebar         | `chat.journey.ts`             | passes                                                                         |
| 2 question cards, last card closes, run continues   | `question.journey.ts`         | passes                                                                         |
| 3 Code mode opens on a code folder                  | `code-mode.journey.ts`        | passes for a remembered folder; the picker branch is `it.todo` (native dialog) |
| 4 model switch, thinking levels                     | `model.journey.ts`            | passes                                                                         |
| 5 two parallel sessions, stable order, working dots | `parallel.journey.ts`         | passes                                                                         |
| 6 a chat page opened in Design starts no turn       | `design.journey.ts`           | passes; on-page editing is `it.todo` (no HTML preview in the browser build)    |
| 7 the wheel scrolls the transcript over any block   | `scroll.journey.ts`           | passes                                                                         |
| 8 a dragged project row is placed and stored        | `projects.journey.ts`         | passes                                                                         |
| 9 project settings: own values and grants           | `project-settings.journey.ts` | passes                                                                         |

Limits: the HTTP transport never reconnects the runtime to another folder, so after
switching to Code the runtime still serves the chat workspace (explorer content is not asserted).
Do not seed the app with real chats or keys; fixtures are invented.
