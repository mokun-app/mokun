# Web Fetch Engines

How `web_fetch` renders JavaScript-heavy pages, which engines are available,
and how the choice is made; how a page is read, and how `deep_research` runs.

`web_fetch` is the one page-reading frontdoor on both surfaces. Its `mode`
selects the job: `fetch` (default, page text as Markdown, optional 1-3 hop
crawl via `crawl_depth`), `collect` (records persisted to a JSONL collector)
and `scrape` (structured fields from one page).

`web_search` walks a backend chain (`tools/web/web-search-engines.ts`): the configured
backend first, then the keyless fallbacks Exa and DuckDuckGo. Brave needs an
API key and SearXNG a base URL; a backend missing its configuration is
skipped. Settings → Web Search → **Search with** picks the backend (Built-in
multi-search, Exa, DuckDuckGo, Brave Search, SearXNG).

## The engine slot

`web_fetch` always starts with a **static fetch** through Mokun's SSRF plane
(`web-search-ssrf.ts`) — unless the **donsetch-first** preference is active
(see Settings below). Escalation to a JS-capable engine happens when:

- the model explicitly asks for `render_javascript: true`, or
- the static fetch got an access denial (HTTP 401 / 403 / 429 — donsetch
  then starts at its ghost-browser tier), or
- the static content looks like an unrendered JS shell
  (`JavaScript-rendered` marker / empty body), or
- the body is a **bot-wall challenge page** (Cloudflare-style markers such as
  "Just a moment..." / challenge frames — lots of text, none of it content), or
- the URL is a **PDF whose text extraction came up empty or scanned-thin**
  (donsetch re-parses it with pixel-fusion + OCR).

The escalation is owned by one plane: `web-fetch-engine.ts`. It validates the
URL through the same SSRF plane _before_ spawning any engine subprocess, then
walks the engine chain. First engine that returns content wins; the result
carries a machine-readable provenance notice (`[engine: donsetch tier=1]`)
analogous to the existing `[redirected: …]` line.

## Reading a page

Every page read — `web_fetch` and `deep_research` alike — goes through one
reading step (`readWebPages` in `web-fetch-handler.ts` →
`processWebFetchPage` in `web-fetch-digest.ts`):

- A static fetch keeps up to 48k chars of the page (`FETCH_READ_MAX_CHARS`),
  not just its first screen.
- The digest (and, without a digester, the raw excerpt) reads the passages
  that match the reading `goal` (`web-passage-select.ts`: BM25 over paragraph
  chunks, page head kept, gaps marked `[…]`), so a long report or PDF is read
  where its answer is.
- Each read has a status: `read`, `not_relevant` (the digester answered
  `NOT_RELEVANT`), `blocked` (an access denial or bot wall that survived
  escalation — `isBlockedFetchPage`), or `failed`. Only `read` pages count as
  research sources.
- A chat keeps every read: the excerpt goes to `.mokun/research/notes.md` in
  its session folder, the full page to the archive
  (`.mokun/research/sources/`). A code project is the user's tree, so a read
  writes there only when the call names the file (`notes_path`,
  `researchLedgerPath` in `web-fetch-digest.ts`); the `/research` command
  names it.
- A page that loaded (`read` or `not_relevant`) also brings its site's icon
  for the source rows (`web-page-favicon.ts`): the icons the page declares on
  its own origin, then `/favicon.ico`, never another host and never a
  third-party icon service; a redirect off the origin is refused. The read
  waits at most `ICON_WAIT_MS` for it, one answer per origin is kept for the
  process, and the icon rides the result's display channel as a source
  `favicon`. A source that was only a search hit gets no request; clients
  show a loaded site's icon on every source of that site and a letter
  otherwise.

## Deep research

`deep_research` (chat only) runs the whole loop in one call
(`deep-research-handler.ts`):

1. **Plan** 4-5 queries from different angles (dated: the brief carries today).
   The model writes `topic` as a paraphrase; the planner also gets the user's
   own request and is told to build on the request, not on assumptions the
   paraphrase added, and to match the kind of sources to it (scholarly work →
   journals, books, repositories; products → specs and tests; events → news).
2. **Search each query** (`deep-research-sources.ts`; JSON or TOON results) and
   draw the round's reading list **across** the queries — hit 1 of every query,
   then hit 2, … — deduplicated by canonical page identity
   (`canonicalSourceKey`) and spread over sites (`sourceSiteKey`; a preference
   that relaxes when only one site has the answer). Within a query, hits are
   read in **quality order**: publisher class from the one host classifier
   `classifySourceHost` (`web-search-filters.ts` — official, academic, docs,
   news ahead; user-generated platforms last), the named `entity`'s own site,
   and how much of the topic title + snippet address, then the engine's rank.
   User-generated pages fill a round only when nothing better is left. The
   classes name kinds of publishers, never topics.
3. **Read** through the reading step above; later rounds read for the gap they
   chase.
4. **Gap analysis** (planner side call) proposes new queries; queries already
   run are dropped, and two rounds without a new source end the run
   (`deep-research-round-control.ts`). It may also return `reframe` when the
   request or the findings show the paraphrased topic rests on a wrong
   assumption; later rounds, the cross-check and the result then use the
   corrected framing, and the result says so. `min_sources` /
   `min_confidence` are **floors** — the run keeps going until they are met;
   it stops on them only with an explicit `stop_when`.
5. **Evidence map** (`deep-research-evidence.ts`): one side call ties the key
   claims to every source label that states them, lists conflicts and
   uncovered aspects. Claims confirmed by 2+ sites feed the confidence verdict
   (`web-research-confidence.ts`: coverage — sources (user-generated at half
   weight), distinct sites, official/academic hosts — plus corroboration, minus
   conflicts). A failed planner side call is never silent: `createResearchPlanner`
   logs its outcome (`reasoning_exhausted`, `truncated`, `empty`, `tool_call`,
   `error`) and the verdict reads e.g. "claims not cross-checked (the model
   spent its reply budget on reasoning)". A cut-off reply still yields every
   complete claim (lenient JSON parsing).
6. **Result**: control lines and labeled sources first, the evidence map, then
   per-source findings water-filled into what the live context budget leaves
   (`tool-call-context.ts`). Every source's full reading goes to a per-run
   report, `.mokun/research/runs/<stamp>-<topic>.md`.

Bounds: rounds (default 6, max 10), 40 pages, 20 minutes, and Stop — the run's
abort signal reaches the handler, its page fetches and its side calls
(`tool-call-context.ts`). `entity` pins research about one named person,
company or product: every query keeps the name and sources that do not name it
are skipped. The answer cites `[S3]` / `[S2, S5]`; at commit
`source-label-citations.ts` rewrites those labels into the turn-wide `[n]` the
clients render, so a label always points at the source the tool listed.

## Engines

| Engine       | Ships                                 | License                                                             | Notes                                                                                       |
| ------------ | ------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| **donsetch** | downloaded on first use (not bundled) | AGPL-3.0 (process boundary; upstream's release carries the license) | Chrome-true TLS fingerprint, bot-wall solve-and-bounce, `--focus` BM25 content cut, PDF OCR |
| **Crawl4AI** | user-installed Python (`crawl4ai`)    | Apache-2.0                                                          | original escalation engine, kept as fallback                                                |
| **static**   | —                                     | —                                                                   | the floor; always runs first (except donsetch-first), always the fallback result            |

## Settings

Settings → Web Search → Reading Pages → **Open pages** (`webFetchEngine`):

- `auto` (default, "Automatically") — static first, then donsetch → Crawl4AI on triggers
- `donsetch-first` ("Always in the built-in browser") — skip the static attempt entirely: the page is fetched
  through donsetch's Chrome-true stack from the start. Costs a bit of latency
  on simple pages, but avoids the double roundtrip on bot-walled/JS-heavy
  sites (the static attempt there is guaranteed waste) and cannot misread a
  wall as content. Falls back to the static path when the binary is missing.
- `donsetch` ("Built-in browser when needed") — donsetch only, static floor remains
- `crawl4ai` ("Crawl4AI when needed") — Crawl4AI only
- `static` ("Never run JavaScript") — never escalate

The setting is read live per escalation; changes apply to the next fetch
without a restart.

## donsetch search (consensus backend)

`web_search` can additionally use the same binary as a **keyless
consensus backend**: multi-engine fanout + cross-engine consensus + local
semantic reranking, no API key. It is the default; Settings → Web Search →
Search with picks another backend instead (`donsetchSearch`). A settings file
from before it was the default that still holds the old default choice
(DuckDuckGo, Exa off, no Brave key or SearXNG URL) is moved to it once.

- When on, donsetch runs **before** the standard backend chain; an empty
  result, a missing binary, or any failure falls through to that chain —
  never a dead end.
- The backend is a plain chain member: filters (domains, recency, source
  kind), caching, and ranking apply unchanged.
- The first search may download rerank models (~24 MB) into the state dir
  (see below); fetches do not.

## State & privacy

donsetch learns across runs (ghost cache, bypass profiles, page history) and
keeps all of it in its cache folder: `$HOME/Library/Caches/donsetch` on macOS,
`$XDG_CACHE_HOME/donsetch` (else `$HOME/.cache/donsetch`) on Linux. Mokun
points donsetch subprocesses at `donsetch-home/` in its own config folder
(`~/Library/Application Support/mokun/` on macOS), setting `HOME` and, on
Linux, `XDG_CACHE_HOME` inside it, so:

- nothing leaks into the user's real cache directory,
- wiping the learned state is one `rm -rf` of that directory,
- by default the subprocess runs **stateless**
  (`DONSEEK_NO_DISK_STATE=1`): in-memory learning still works within one
  invocation, but nothing persists between fetches.

Windows is the exception: donsetch asks the shell for the Local AppData known
folder, which no environment variable moves, so its cache and ghost profile
stay in `%LOCALAPPDATA%\donsetch` — donsetch's own folder, never a browser
profile of the user's. Even stateless, donsetch writes its ghost profile and
page history there (on Linux and macOS inside `donsetch-home/`).

Persisting across sessions is an explicit opt-in — set
`MOKUN_DONSETCH_PERSIST=1` in the runtime environment (cookies/bypass
profiles warm-start across sessions; that is a privacy/product decision, not
a silent default). A custom location can be set with
`MOKUN_DONSETCH_STATE_DIR=/path`.

## Binary discovery & environment

`web-donsetch.ts` resolves the binary in this order:

1. `$MOKUN_DONSETCH_BIN` (explicit override, useful for development)
2. the pinned release installed in Mokun's tools folder
   (`<config>/tools/donsetch/<tag>/donsetch`, `donsetch.exe` on Windows)
3. `PATH` (covers `brew install` / `npm i -g` installs)

When none is found the lookup returns null and starts the background download
(below); the page is served by the built-in reader meanwhile.

### First-use download

Mokun does not ship donsetch. The first `web_fetch` / `web_search` that would
use it and finds none starts one background download of the release pinned in
`scripts/donsetch-pin.json` (repo, tag, per-platform asset and SHA-256; shipped
as data next to the runtime). Rules, in `web-donsetch-install.ts`:

- The source is only `github.com/<repo>/releases/download/<tag>/<asset>` of the
  pinned repo; no mirror, never "latest". The pin changes only with a Mokun
  release; a newer pin downloads its version once and removes the old one.
- The tarball is hashed while it downloads; nothing is unpacked or run unless
  the SHA-256 equals the pin. A mismatch deletes it for good.
- The archive is unpacked whole by the system tar (System32's `tar.exe` on
  Windows): the Windows build loads `pdfium.dll` from beside `donsetch.exe`,
  the Linux x64 build its ONNX runtime library.
- Before it is placed, the binary is started once (`--version`). A release
  this machine cannot run is not installed — upstream's Windows build needs
  AVX, which Windows on Arm's x64 emulation exposes only since its late-2025
  update; an x64 CPU without AVX or a too-old glibc fail the same way. A marker
  in the tools folder then keeps the download from repeating for a week.
- Install is atomic (private temp folder, one rename, mode 0755), so two
  runtimes starting at once cannot leave a half-written binary.
- It runs in the runtime process, not the agent shell (the shell sandbox
  write-protects the config folder). No dialog, no waiting: until it lands,
  fetches use the built-in reader (`html-to-markdown.ts`); an explicit
  `render_javascript: true` then carries a note that no rendering engine
  could run.
- No network, a blocked host, a 5xx or an interrupted transfer retry later
  with a doubling backoff (5 minutes up to 6 hours). A deleted release (4xx),
  a hash mismatch or a platform the pin does not list stay on the built-in
  reader for the rest of the session. Each failure writes one `[donsetch]`
  line to the runtime log and nothing to the chat.
- Engine preferences `static` and `crawl4ai` never ask for donsetch, so they
  never download it.

The pin lists macOS on Apple silicon, Linux on x64 and arm64, and Windows on
x64 and arm64. Upstream builds no Windows on Arm binary, so `win32-arm64` runs
the x64 build under the system's x64 emulation, like the Chromium and ffmpeg
the app ships there. The Tauri sidecar and the macOS bundle both carry the pin
beside the runtime (`stage-backend-bundle.mjs`, `bundle-runtime.sh`).

A failing engine returns `null` and the slot falls through; a donsetch
regression can never break `web_fetch` or `web_search`.

Ghost-dom (tier 2) launches a browser (`web-donsetch-ghost.ts`). Donsetch's own
lookup prefers the user's installed Chrome (`/Applications/Google Chrome.app`,
Program Files, the distribution's package) over Playwright's current layout.
Mokun pins `DONGHOST_CHROME` to the Playwright Chromium the app ships
(`ensure-browsers.ts`, `<resources>/ms-playwright`) or downloaded, so research
fetches never exec the user's Chrome or open its profile.
An explicit `DONGHOST_CHROME` in the environment still wins. The ghost
user-data-dir is rotated when that pin changes, so a profile written by
system Chrome is not reused by Chrome for Testing.

The pin goes through a launcher (`mokun-ghost-chrome` in the donsetch HOME),
because donsetch has no flag pass-through. On macOS it also runs the browser
headless: donsetch's off-screen window is pulled back onto the screen there,
and a headful browser is a foreground app, so every ghost fetch would show a
window, add a Dock tile and take the focus. Headless keeps the same Metal
WebGL, client hints and plugins; the launcher's screen and window switches
replace its default 800×600 screen. An explicit `DONGHOST_CHROME` runs through
the same launcher.

Even headless, a Chromium start on macOS registers as a foreground app for a
few hundred milliseconds, so the Dock tile still flashes once. donsetch adds a
`--version` probe before each browser use, and `donsetch search` probes several
times at once. The launcher answers that probe itself, from the bundle's
`Info.plist`, so only the real browser start remains. A binary outside an `.app`
bundle answers the probe itself.

On Linux the launcher adds only `--password-store=basic` (no keyring prompt
under the redirected HOME). donsetch renders headful on its own Xvfb display
(`:99`) when `Xvfb` is installed and headless otherwise, so nothing appears on
the user's desktop either way. Chromium's sandbox needs unprivileged user
namespaces; where the kernel denies them to unconfined programs (Ubuntu 23.10+
through AppArmor, `kernel.unprivileged_userns_clone=0`, or a zero
`user.max_user_namespaces`) Chromium aborts at start, so Mokun sets donsetch's
`DONGHOST_NO_SANDBOX=1` there (`--no-sandbox --disable-setuid-sandbox`, as
Playwright launches Chromium). Where the namespaces are allowed the sandbox
stays on.

## Power users: donsetch as a full MCP server

The binary can do much more than single-page fetches (search with
semantic reranking, crawling, PDF OCR). You can expose the whole surface as
an MCP server — it runs through Mokun's existing MCP stack (permission asks,
per-server toggles, the hybrid MCP route), no extra code:

```json
{
  "mcpServers": {
    "donsetch": {
      "command": "donsetch",
      "args": ["mcp", "--supervised"]
    }
  }
}
```

Paste it on the Connectors page (sidebar) → **Add custom connector** (the Claude Desktop
`mcpServers` shape is accepted). The command needs `donsetch` on `PATH`
(`brew install donsetch`) or an absolute path to a binary; Mokun's own
download lives under `<config>/tools/donsetch/<tag>/`.

Notes:

- The MCP server and the fetch-engine slot are independent — you can run
  both; the engine slot stays the default path for `web_fetch` escalation.
- First search use may download rerank models (~24 MB); the fetch path does
  not download anything.
