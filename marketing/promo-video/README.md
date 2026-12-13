# Mokun promo video

A 39 s launch cut in 16:9 and a 26 s vertical cut, both rendered from code. They use the Riso
look of the website, the Windows installer and the Mac disk image: flat apricot and paper, ink
lines, hard offset prints and paper grain.

The app footage is the real Tauri client. It comes from the scripted capture harness
(`?parity=1&fixture=site`), where every person, firm and amount is invented, and from the
app's own design templates. Type, camera moves and the soundtrack are code.

RESEARCH.md has the best practice the cut follows, with sources.

```bash
npm --prefix apps/tauri-gui run dev                       # one shell: the capture harness
node marketing/promo-video/capture.mjs                    # → captures/*.png (2×) + captures/marks.js
node marketing/promo-video/render.mjs                     # → out/mokun-promo.mp4 + out/mokun-promo-short.mp4
node marketing/promo-video/render.mjs --cut main          # only the 16:9 cut (or --cut short)
node marketing/promo-video/render.mjs --fps 60            # smoother, twice the render time
node marketing/promo-video/render.mjs --no-audio          # picture only
node marketing/promo-video/render.mjs --cut short --stills 3,12   # single frames as PNG (output time)
```

The render writes:

- H.264 High at 30 fps, with the moov atom at the front (faststart).
- Sound at −14 LUFS.
- A poster PNG of the end card for each cut.
- No frame folders: frames go straight into `ffmpeg`.

Both cuts take about 70 s on an M4 Pro. You need Playwright's Chromium and `ffmpeg`.

To preview, open `index.html` in a browser:

- `?t=20` jumps to 20 s, and `&paused` holds there.
- `&format=tall` shows the vertical layout.
- `&cut=short` plays the short cut.
- Space pauses, and ← / → move 2 s.

`captures/` and `out/` are gitignored. After the UI changes, run `capture.mjs` again and the
video follows. The camera aims at text marks (`marks.js`), not at fixed coordinates. If a mark's
text is renamed, the capture fails instead of aiming at nothing.

| File          | Role                                                                                              |
| ------------- | ------------------------------------------------------------------------------------------------- |
| `index.html`  | The scenes: markup, timings (`data-in`, `data-cam`, …), copy, and the cuts' source ranges         |
| `styles.css`  | Riso look; one layout block each for `wide` (1920×1080) and `tall` (1080×1920)                    |
| `engine.js`   | Deterministic timeline: `window.renderAt(t)` draws any moment, maps cuts, collects sound cues     |
| `scenes.js`   | Paper grain, the mode switch, the end-card cup, sound cues for the pile                           |
| `capture.mjs` | Walks the app, takes screenshots, records where the camera's target text sits                     |
| `audio.mjs`   | Soundtrack synthesizer: electric piano, soft kit, paper / print / key foley → WAV                 |
| `render.mjs`  | Frames → `ffmpeg` → MP4, loudness-normalized sound, poster frame                                  |
| `brand/`      | The cup and the wordmark (copies of the website's Riso SVGs, kept here so the video stands alone) |

## Main cut (16:9, 39 s)

The story: hand it the work, one workspace does all of it, built for local models and open to
any model. Cuts sit on the 0.6 s beat (100 BPM).

| Time      | Scene                                                                                                                                                                                                                                                 |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0–3.6 s   | Hook: invented quotes, notes, a receipt and a bug note fall into a pile — "Hand it the _pile._"                                                                                                                                                       |
| 3.6–8.4   | One workspace: the Chat, Code and Design windows dealt like prints, then Memory · Word/Excel/PowerPoint · browser · automations · iPhone app · Chrome extension — "Chat, code and design in _one place._"                                             |
| 8.4–14.4  | Chat: "Which of these laptop quotes should the school take?" → the comparison, the pick, two .docx files — "Get the work _back._"                                                                                                                     |
| 14.4–20.4 | Code: "Checkout does nothing on older iPhones. Fix it." → the cause and what changed in the project — "The fix, in your _code._"                                                                                                                      |
| 20.4–25.8 | Design: the brief in Design mode, pages from the app's templates — "Ready to _present._" + PowerPoint / PDF export                                                                                                                                    |
| 25.8–32.4 | Models: onboarding "Choose who does the thinking"; "Built for local _models._" with the servers found on the machine (LM Studio · Ollama · llama.cpp · vLLM), then "Or plug in any _provider._" with cloud providers and any OpenAI-compatible server |
| 32.4–39 s | End card: the cup, the wordmark, "One AI workspace.", "Made for local models. Works with any model.", mokun.app, "Free and open source" and the platforms                                                                                             |

The mode switch (Code · Chat · Design) stays on screen through Chat, Code and Design and moves to
the mode each scene shows.

## Short cut (9:16, 25.8 s)

The short cut plays these scenes in the tall layout:

- the hook;
- One workspace;
- Chat, until the files land;
- Models;
- the end card.

Code and Design are left out. The cut's ranges are in `window.PROMO_CUTS` in `index.html`.

## Facts on screen

Every fact on screen is read from the code. When one changes, change the copy:

| Fact on screen                                                           | Source                                                                                                                                      |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| "147 templates"                                                          | `templates` in `packages/swift-gui/Mokun/Resources/runtime/design-pack/index.json`                                                          |
| Servers found on the machine (LM Studio, Ollama, llama.cpp, vLLM)        | `KNOWN_LOCAL_SERVERS` in `runtime/src/provider/local-server-discovery.ts` (also Jan, KoboldCpp, text-generation-webui, GPT4All)             |
| Cloud providers, any OpenAI-compatible server                            | `ProviderType` in `runtime/src/provider/provider-types.ts` (23 cloud providers plus `custom`)                                               |
| Memory, Office files, browser, automations, iPhone app, Chrome extension | `runtime/src/memory/`, the artifact tools (docx / xlsx / pptx), the browser pane, Automations, `packages/ios-gui`, `apps/browser-extension` |
| PowerPoint and PDF export                                                | the deck exports in the Design preview                                                                                                      |
| The answers and steps                                                    | the website fixture (`apps/tauri-gui/src/test/fixtures/site-showcase.ts`)                                                                   |
| "Free and open source"                                                   | Apache 2.0 (`LICENSE`)                                                                                                                      |
