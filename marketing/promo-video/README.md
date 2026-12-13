# Mokun promo video

A 106 s, 1080p promo rendered from code. The app footage is the real Tauri client,
captured from the scripted capture harness (`?parity=1`, invented fixture data only)
and the `dev-harness` component pages; type, camera moves and the soundtrack are code.

```bash
npm --prefix apps/tauri-gui run dev                  # one shell: the capture harness
node marketing/promo-video/capture.mjs               # → captures/*.png (2×, local only)
node marketing/promo-video/render.mjs                # → out/mokun-promo.mp4 (30 fps, with sound)
node marketing/promo-video/render.mjs --fps 60       # smoother, twice the render time
node marketing/promo-video/render.mjs --no-audio     # picture only
node marketing/promo-video/render.mjs --stills 3,25  # single frames as PNG
```

Open `index.html` in a browser for a live preview (`?t=20` jumps to 20 s, `&paused`
holds there; Space pauses, ←/→ seek 2 s). Needs Playwright's Chromium and `ffmpeg`.
`captures/` and `out/` are gitignored: re-run `capture.mjs` after the UI changes and
the video follows.

| File          | Role                                                                         |
| ------------- | ---------------------------------------------------------------------------- |
| `index.html`  | The scenes: markup, timings (`data-in`, `data-cam`, …) and copy              |
| `styles.css`  | Look — palettes mirror `apps/tauri-gui/src/ui/theme/palette-*.generated.css` |
| `engine.js`   | Deterministic timeline: `window.renderAt(t)` draws any moment                |
| `scenes.js`   | Icons, the facts grid, the two motions the attributes do not cover           |
| `capture.mjs` | Walks the app and screenshots the states the scenes show                     |
| `covers.mjs`  | Invented design pages used as project covers in the Design capture           |
| `audio.mjs`   | Soundtrack synthesizer (pad, arpeggio, bass, scene swells) → WAV             |
| `render.mjs`  | Frames → `ffmpeg` → MP4, muxed with the soundtrack                           |

| Time     | Scene                                                                  |
| -------- | ---------------------------------------------------------------------- |
| 0–6 s    | Cold open: a greeting from the app, then the logo                      |
| 6–12 s   | Three modes: Code, Chat, Design                                        |
| 12–20 s  | Local-first: local servers, 26 providers, privacy                      |
| 20–34 s  | Code: a real turn — steps, answer, approval modes                      |
| 34–42 s  | Evidence: “done” is held until fresh checks pass                       |
| 42–48 s  | Sub-agents                                                             |
| 48–60 s  | Chat: cited research, plan, created files, a places card               |
| 59–67 s  | Design: the brief and the fifteen things it makes                      |
| 67–78 s  | Design: a deck with variants, comments, exports                        |
| 78–85 s  | Automations: schedule, folder trigger, `@` in a chat                   |
| 84–91 s  | Connectors over MCP, the built-in browser, skills                      |
| 91–100 s | Twelve more: memory, checkpoints, sandbox, hooks, backup, Companion, … |
| 99–106 s | Outro                                                                  |

Every number on screen is read from the code, not from the docs — when one changes,
change the copy: provider count (`provider/provider-types.ts`), builtin tools
(`agent/code-surface-final.test.ts`), tree-sitter grammars (`symbols/language-parser.ts`),
templates and design systems (`design-pack/index.json`), concurrent sub-agents
(`MAX_CONCURRENT_SUBAGENTS`), hook events, UI languages (`i18n/ui-locales.ts`).
