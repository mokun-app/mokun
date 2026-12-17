# Knowledge Systems

Mokun has three complementary knowledge stores, all local and SQLite-backed. Semantic retrieval uses a **bundled** on-device embedding model and degrades to keyword search if it is disabled or still cold.

| System                | Stores                                      | Retrieval                                                 | Agent tools                                                                                                            |
| --------------------- | ------------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Memory**            | Facts, decisions, conventions per workspace | FTS5/BM25 + optional embeddings (RRF fusion)              | `extract_memory`, `recall_memories`                                                                                    |
| **DocSync**           | Version-pinned external framework docs      | Chunked FTS5/BM25 with trust weighting                    | `search_docs`                                                                                                          |
| **Project knowledge** | Local project documents and source code     | Word FTS + trigram + embeddings (RRF) + optional reranker | chat: `search_project_knowledge`; code: `workspace_navigate` `mode:"knowledge"` (index kept current in the background) |

---

## Memory

Cross-session knowledge with quality gates (deduplication, contradiction detection) at write time, stored in `memories.db` in Mokun's config directory.

**Where memory runs.** Projects and code workspaces always; the general Mokun Chat space only after its opt-in (`chatSpaceMemoryEnabled`, off by default — one owner, `memory-feature-gate.ts` in the CLI). Injection, extraction, consolidation, the memory tools and the GUI's memory endpoints follow the switch live; the memory tools stay on the tool surface (KV prefix) and answer that memory is off. The first time the model tries `extract_memory` there, an attended general chat (not incognito, not an agent run) asks the user once whether to turn memory on (`cli/gui/memory-offer.ts`; question text `ask.memory_offer.*`): an answer, either way, is recorded in `chatSpaceMemoryOffered` and the question never returns; "turn on" sets `chatSpaceMemoryEnabled` through the settings pipeline and the same call saves.

**Scope.** Memory is strictly per workspace: every record is written under the workspace hash of the project or code folder that wrote it (category `preference` included), and a workspace reads only its own records. Another workspace is readable, read-only, only through an explicit link — `memoryLinks` in a chat project's manifest, or `memoryLinks` (absolute folders) in a code workspace's `.mokun/settings.json` (`cli/gui/memory-links.ts` resolves both). Nothing is visible everywhere. The former global bucket (`global-user`) was returned to the workspaces of the sessions that wrote it at startup (`memory-scope-migration.ts`); records whose session no longer exists stay in it and are readable only by linking `global-user`. The answer language never comes from memory.

**Saving.** `extract_memory` accepts a `memories` array — the agent saves all its end-of-task knowledge in **one** tool call (every extra call is a full LLM round trip). Each save also schedules an embedding vector, fire-and-forget — saving never waits on the embedding model. What a save does to older memories (`memory-write-pipeline.ts`): a paraphrase of a stored memory (cosine ≥ 0.91, same category) confirms that memory instead of adding a copy; a memory saved under the **same topic** with different content replaces the old one when it is at least as confident; a memory that is only about the same theme (cosine 0.73–0.91) is stored beside it and named in the result as `related`. Similarity alone retires nothing: in a project's memory, different facts about one subsystem sit in that band as well as a changed version of a fact.

**Vector storage.** Vectors are Float32 BLOBs (`memory_embeddings.vector`, 4 bytes per dimension, codec `embeddings/vector-codec.ts`). An older table with JSON vectors (`vector_json`) is derived data: opening the database drops it and the embedding backfill (`backfillMissing`) embeds those memories again.

**Retrieval is hybrid:**

1. **FTS5/BM25** — porter-stemmed, prefix-matched full-text search (topic weighted 4×, tags 2×) fused with confidence and recency. Always available.
2. **Embeddings** — cosine similarity over stored vectors, fused with the lexical ranking via Reciprocal Rank Fusion (k=60). A memory titled "sign in handler" is found for the query "authentication" with zero token overlap.

**Context injection is query-aware and KV-cache-safe.** Once per user message, `MemoryContextInjector.prepareSubmit()` ranks memories against your actual request and freezes the snapshot for the whole run. The snapshot is committed **append-only into history** as a system notice (`agent/orchestrator/memory-history-commit.ts`), never re-served from the request tail, so the provider's prefix cache survives every tool-loop turn.

### Single-slot memory protocol

The local serving constraint is one provider slot with a prefix cache: the bytes sent are both the cache key and the model input. Memory therefore runs in three lanes instead of making a live database mutation appear in the already-running prompt:

| Lane                 | Operation                                                       | When                                                                                  | Prompt/cache effect                                                                     |
| -------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| **Write**            | `extract_memory` or automatic extraction saves a durable record | In the normal tool flow, or in the idle pass after a chat settles                     | Appended as a normal tool / side-call result. It does not refresh the current snapshot. |
| **Read**             | `prepareSubmit()` retrieves and ranks memories                  | Once at the start of a user submit, before the first provider turn                    | One submit-frozen snapshot, committed once into history. All tool-loop turns reuse it.  |
| **Boundary refresh** | A new snapshot is prepared                                      | Next user submit; after a mid-submit compaction the submit context is committed again | Paid only at a boundary that already rebuilds the prompt view.                          |

- A `recall_memories` call is an explicit in-flow read: its result is visible to the current turn, but it does not rewrite the injected snapshot.
- Writes made during a run become visible at the next submit.
- **Automatic memory** runs in the idle pass — 45 s after generation stops, or on a session switch — never while any chat of the runtime is generating, and is aborted by your next submit. It is a warm side call (`agent/warm-side-call.ts`): it continues the chat's live prefix with one extraction brief instead of sending an isolated prompt that would evict the warm KV slot. Memory consolidation (retiring duplicates) runs on session switch only.
- A failed or timed-out memory write is an enrichment failure, never a reason to retry or rebuild the user-facing prompt.

**Embeddings are built in — no setup.** Mokun ships a small on-device embedding model (EmbeddingGemma 2, multilingual) via ONNX Runtime in a worker thread. There is no endpoint or API key; semantic retrieval works offline. The model stays cold until first real semantic use (chat inject / search / knowledge). Missing vectors backfill a few seconds after that first use — never during connect. Turn **Search by meaning** off under Settings → Advanced on low-RAM machines — keyword search still works.

While the model is cold or disabled, retrieval falls back to keyword search.

---

## DocSync

Version-pinned, **offline** framework documentation matched to your `package.json` — the agent answers API questions from docs for your _exact_ dependency versions, no internet required at answer time. DocSync belongs to code projects: project settings → DocSync (the toggle **Fetch docs for this project's stack**, off by default, syncs automatically when on) or the CLI:

```bash
mokun docs detect | status
mokun docs sync [<tech>@<version>]
mokun docs add <tech>@<version>
mokun docs prune
```

**Sync:**

- Detects React / Next.js / TypeScript (plus any user-configured tech) from `package.json`
- **llms.txt-first**: every source is probed for `llms-full.txt` — the agent-optimized whole-docs markdown standard — before falling back to page fetches with automatic HTML→markdown conversion
- Conditional fetching: per-page content hashes + HTTP ETags skip unchanged pages entirely
- Orphaned pages are pruned; the index stays in lockstep with snapshots

**Search**: pages are split into heading-aware ~450-token chunks indexed in FTS5; queries rank by BM25 (headings 3×) weighted by source trust (official 1.0, third-party 0.75). The agent's `search_docs` tool returns token-budgeted sections tagged `react@19.1.0` style; its description tells the model to try it **before** `web_search` for libraries the project uses. When the bundled Context7 MCP server is connected, the prompt adds a docs ladder: `search_docs` → Context7 → web.

**Custom sources** — `.mokun/docs/sources.json`:

```json
[
  { "tech": "hono", "baseUrl": "https://hono.dev", "trust": "official" },
  {
    "tech": "vue",
    "baseUrl": "https://vuejs.org",
    "pages": [{ "slug": "guide", "path": "/guide/introduction.html" }]
  }
]
```

`pages` may be empty when the site ships `llms-full.txt` (probed automatically). User techs participate in `package.json` version detection.

Storage: snapshots in `.mokun/docs/<tech>/<version>/`, index in `.mokun/docs/index.db`, 7-day freshness TTL, `prune` keeps the two newest versions per tech.

---

## Project knowledge

Semantic search over the project's documents **and** source code, in both modes: chat projects index their documents plus every live chat's working folder; code workspaces index the workspace. The index lives in `.mokun/project-knowledge.db`; file watchers re-index the paths that changed, with a slow full reconcile as backstop. Extracted documents are cached in `<configDir>/document-cache`, so a folder of PDFs is extracted (and OCR'd) once.

- **Formats** — text and data (Markdown, plain text, CSV/TSV, JSON/JSONL, XML, HTML, YAML, TOML, INI), PDF, Word/RTF/ODT, PowerPoint/ODP, Excel/ODS, EPUB, email (eml, emlx, mbox, msg), and source code in common languages (TypeScript/JavaScript, Python, Go, Rust, Swift, Java/Kotlin, C/C++/C#, PHP, Ruby, SQL, GraphQL, Vue/Svelte/Astro, shell scripts — code gets its own chunking). Binary documents are read through the one document plane (`tools/document/extract-artifact.ts`). Pictures (PNG, JPEG, HEIC, …) are indexed by their OCR text, name, size and date — from document sources and working folders only, never from a code workspace (`isIndexableFile` in `project-knowledge/project-knowledge-helpers.ts`).
- **Recordings** — audio and video are indexed only in folders you opted in after seeing the transcription cost (`tools/document/media-transcription.ts`, opt-ins in `<configDir>/media-transcription.json`): macOS speech recognition first, else the bundled whisper.cpp. Transcripts live in the document cache; the folder is never written.
- **Retrieval lanes** (`project-knowledge/project-knowledge-lexical-lanes.ts`, `-trigram-lane.ts`, `-search.ts`) — word FTS (BM25, prefix terms; ranked ids are filtered and read one by one, and a term that matches more chunks than the posting budget of 8,192 is left out while a rarer term remains — when every term is that common the rarest is kept — because `bm25()` visits every match), a trigram lane for infix matches and compound words (the AND of a term's trigrams over the first 12,000 candidates, a pool of 10× the page, 200 to 1000 rows, verified as a substring and ranked by term frequency — the `detail=none` trigram index has no phrase or BM25 data), a substring scan over title, path and text that runs, in id windows, only when no other lane found anything, and built-in on-device embeddings (same kill switch as semantic memory), fused by RRF union (`retrieval/hybrid-fusion.ts`, k=60) so a hit from any lane survives.
- **Reranker** — the bundled Qwen3-Reranker 0.6B rescores the top 10 fused hits in a worker that is unloaded after 3 idle minutes (about 3 GB while loaded). Searches in a chat's working folder are reranked by default; **Sharper search everywhere** (`projectRerankerEnabled`, off by default) extends it to every search. Both need **Search by meaning** (`project-knowledge-config.ts` in the CLI).

**Storage (schema v5).** Meta `schema_version` is the storage shape (`KNOWLEDGE_SCHEMA_VERSION`, `project-knowledge-schema.ts`); `INDEX_VERSION` stays the chunk-shape fingerprint, so a storage change never re-extracts or re-embeds a file. Vectors are Float32 BLOBs (`project_knowledge_embeddings.vector`, 4 bytes per dimension, `embeddings/vector-codec.ts`), about a quarter of the JSON text they replaced. Chunk text lives once, in `project_knowledge_chunks`: the word FTS (`path, title, text`) and the trigram index (`title, text`, `detail=none`) are contentless tables whose rowid is the chunk id, so deleting a file's rows is a rowid lookup (the unused `chunks.path` index is gone). A new database is created with `auto_vacuum = INCREMENTAL`, and a pass that left more than ~8 MB of free pages hands them back (`reclaimFreePages`). An index of an older schema (or a version-5 file whose chunk table lacks a current column) is derived data, so it is not converted: opening it drops every table, keeps only the pause (`indexing_paused`), and the boot pass of `KnowledgeFreshness` re-reads the sources into an empty index in the current shape; `search` finds nothing and `status()` counts up until then. An index of a newer schema is never discarded or written: it stamps `user_version`, and `openGuardedSqlite` opens such a file read-only with a `database_newer` notice. `clear()` drops and recreates the tables in the current schema (the pause survives).

**Vector precision.** The codec also holds int8 (a Float32 scale plus one signed byte per dimension, 772 B at 768 dimensions) and float16 forms (`embeddings/vector-codec.ts`); the stored format stays Float32 until a measurement says otherwise. `node scripts/validate-knowledge-int8.mjs <project-knowledge.db copy>` replays stored vectors as queries and decides by top-10 overlap with the exact Float32 ranking: mean at least 0.98 and p5 at least 0.9 means int8, failing that the same bar for float16, otherwise Float32 stays; it needs the built runtime and measures document-to-document neighbourhoods, not query-prompt embeddings.

**Footprint.** `measureKnowledgeFootprint` (`project-knowledge/project-knowledge-footprint.ts`) reports where the bytes of `project-knowledge.db` go: disk bytes per index family from `dbstat` (embeddings, chunks, word FTS, trigram, files), each source's share of them, DB bytes per MB of source text and per MB of source file, files that hit the per-document chunk cap, and orphan rows (embeddings, FTS or trigram rows without a chunk, chunks without a file or FTS row). It reads both the text and the blob vector column and both FTS keying schemes. `node scripts/diagnose-project-knowledge-footprint.mjs <project-knowledge.db> [--json]` prints the same report for a database copy and needs the built runtime.

**Caps and size budget.** Chunking stops at its cap instead of computing everything (`chunkText` in `project-knowledge-helpers.ts`, `splitTextByTokenLimitBounded` in `utils/tokenizer.ts`: only a prefix long enough for the cap is encoded), and a file a cap cut short carries a limitation naming what it kept — "Only the first 2,000 of about 14,900 passages were indexed (13 % of the content)" — which the folder progress lists with the other partial files. The caps are 400 chunks per text unit and per code file and 2,000 per document (`MAX_TEXT_CHUNKS`, `MAX_CODE_CHUNKS`, `MAX_DOCUMENT_CHUNKS`); the share is measured in characters (lines for code). Each index family has a warn and a stop level, plus one for the whole file (`project-knowledge-budget.ts`): embeddings 1 / 1.5 GiB, chunks 768 MiB / 1 GiB, word FTS 256 / 384 MiB, trigram 256 / 384 MiB, total 2 / 3 GiB — about 250k / 380k fully embedded chunks at the measured 7.9 KiB each. Overridable per index (`ProjectKnowledgeIndexOptions.sizeBudget`) and per pass (`ProjectKnowledgeSyncOptions.sizeBudget`). A warn is only reported. A stop on a lexical family or the total admits no new file (a file that is already indexed is still re-indexed, deletions always run) and the file is listed as not indexed; a stop on the embeddings family or the total pauses the vector backfill (it resumes on the next pass once the budget allows) while the lexical lanes keep working. The total is the pages in use, read before every file; per-family bytes come from `dbstat` at the start and end of a pass and again whenever the file grew or shrank by 64 MiB. The state is `ProjectKnowledgeStatus.budget` (also in `getProjectKnowledgeStatus`) and `FolderIndexProgress.budget`; refused files count in `FolderIndexProgress.skipped.budgetFiles`.

**Machine text.** Text that is valid UTF-8 but was never written for a reader — a base64 JSON, a data-URI page, a hex dump, a minified bundle, SVG path data — is cut out before chunking, because it fills the 400-chunk cap with noise and about 3 MB of index per file. `reduceMachineTexts` (`project-knowledge-machine-text.ts`) finds the spans from structure only: unbroken base64 / hex runs of 160+ characters (or three wrapped payload lines in a row, or a hex-dump line) with flat character statistics, 20+ number tokens on one line, and a 400+ character line with almost no whitespace and dense ASCII operators. No word lists and no letter statistics, so prose in any script, CSV, JSON values, logs and source are never touched. `withoutMachineTextSteps` / `sourceWithoutMachineTextSteps` (`project-knowledge-machine-chunks.ts`) run after the content is read, never in the walk, on every unit that is not a table: spans become `…` (an embedded picture keeps `data:image/png;base64,…` and the prose around it), and a file whose remainder fits its card extract and that lost at least half its text keeps only a card (name, kind, size, the verdict). That file carries the limitation "machine-generated content (base64 data, 100 % of the text) — only the file card was indexed" and counts in `FolderIndexProgress.skipped.generatedFiles`; a file that lost 10 % or more but keeps readable text is listed as "… was left out". The thresholds and the corpora they were measured on are in `MACHINE_TEXT_LIMITS`. Not caught on purpose: row-per-line dumps (SQL `INSERT`s, logs) look like CSV and logs to a structural test, and number lists under 20 tokens per line (icon paths).

### Folders, cloud files and the file cap

- **One walk.** The sync pass and the folder plan share `project-knowledge/project-knowledge-walk.ts` (pure, no database): the same admission rule and the same cap decide which files belong to a source set. Chat mode indexes at most **5,000** files per pass (`CHAT_KNOWLEDGE_MAX_FILES`, `packages/cli/src/gui/project-knowledge-config.ts`); the index default for code mode and tests is **900** (`DEFAULT_MAX_FILES`). The pass reports when the cap cut files off (`folderIndexProgress.skipped.limitReached`). Watcher-driven paths are not capped, so the cap bounds a pass, not the table.
- **Cloud placeholders are never downloaded.** Listing and `stat` leave an online-only file (OneDrive Files On-Demand, File Provider, iCloud) online; any content read downloads it. A file with `size > 4096` and no blocks (`isCloudPlaceholder`) is skipped before every content read — in the walk, in `indexCandidate` and in the text sniff of unknown extensions — and counted in `skipped.cloudOnlyFiles` / `cloudOnlyBytes`. A file that turns online-only keeps its rows (the stale sweep treats it as present).
- **Orphan prune.** The shared chat index keeps rows only for folders something still refers to. After each full reconcile `ProjectKnowledgeFreshnessService` calls `pruneOutside(retainedRoots)`; the CLI builds the roots (`knowledge-retained-roots.ts`) from every chat project on disk (root, documents, read-only paths — `chatProjectSources`, the builder the chat summary uses), the folders of all stored chats and the live sources. Any failure or an unreadable project index yields `null`, and `null` or an empty list never prunes. Deletes are batched (`chunk_id` is UNINDEXED in both FTS tables, so one `IN (json_each)` per batch instead of one scan per chunk) and the WAL is truncated afterwards. `getProjectKnowledgeStatus.other` therefore only lists retained folders that are not active right now.
- **Pause is persisted.** `setFolderIndexPaused` stores the flag in the index's own `project_knowledge_meta` table, so it survives a restart and a clear. While paused no pass starts (no walk, no targeted index) and no vector batch runs; changed paths and the pending reconcile queue up, and resuming drains them with a full reconcile.
- **Status and clear.** `getProjectKnowledgeStatus` adds `storageBytes` (database + `-wal` + `-shm`), `embeddedChunkCount` out of `embeddableChunkCount` (chunks of source code get no vector — `embedsChunksOf`), `embeddingsEnabled` and `paused`. `clearProjectKnowledgeIndex { rebuild }` deletes every row, vacuums and truncates the WAL; `rebuild: false` leaves indexing paused, `rebuild: true` resumes and runs a full pass. With a `workspaceRoot` the status is that project's own: `fileCount`, `chunkCount`, `lastIndexedAt` and `lastError` sum its `sources` (the index is shared, so another chat's rows and failures never show), `other` is `null`, and a project with nothing indexed answers `available: true`, zero counts and `lastError: null` — the empty state, not a failure. Without one it is the whole index. Both methods are local-only (not on the companion allowlist).
- **Folder plan.** `getFolderIndexPlan { path }` (`project-knowledge-plan.ts`) answers before a folder is attached: admitted files and bytes after the cap, whether the cap truncates, online-only files that stay un-downloaded, whether the path lies in a cloud-sync location, rows already indexed, and rough time and index size. The estimates are rough constants: chunk density from one measured folder (1,638 files / 4.2 GB → 165,775 chunks), the schema v5 index size per chunk (about 7.1 KB, 4.2 KB of it the vector) from a synthetic real-pipeline corpus, and the measured embedding rate of the device the model would run on (`DOCUMENT_CHUNKS_PER_SECOND`: CPU 5.3, WebGPU 12.5 chunks/s), charged only for files whose chunks get a vector; clients show them as "about". A failure answers `{ error }` and never blocks adding the folder.

The Index page of a project's settings holds the per-project toggles (**Search documents**, **Sharper search everywhere**) and lists every indexed folder with its counts and the files it could not read (`getProjectKnowledgeStatus` `sources` / `other`, built by `project-knowledge/project-knowledge-source-status.ts`). **Search by meaning** (`semanticMemoryEnabled`) is app-wide, under Settings → Advanced: off loads neither on-device model. DocSync covers _external_ library docs; project knowledge covers _your_ files — the two indexes are independent.
