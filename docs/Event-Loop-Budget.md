# Event-Loop Budget

The runtime serves IPC, state broadcasts and the agent loop from one Node event loop, and `node:sqlite` (`DatabaseSync`) runs synchronously on that loop. Every synchronous statement, JSON parse or CPU loop is time the GUI waits for. This page records what blocks the loop, how it was measured, and the target architecture: **no single synchronous slice on the runtime's main thread longer than 50 ms**.

## Measuring it

Start the runtime with `MOKUN_SESSION_TIMING=1`. Besides the session-timing marks the runtime then logs `loop.block` (a stall ≥ 50 ms and the label that spent most of it: a sync `timeSessionOp` mark or `sqlite.<knowledge|memory|sessions>`), `loop.delay.p99` (distribution every 30 s) and `sqlite.<label>` (every statement ≥ 20 ms with its SQL). See [Development → Event-loop blocking](Development.md#event-loop-blocking). `node scripts/session-timing-summary.mjs` aggregates the lines.

An async mark (`timeSessionOpAsync`, `bootstrap_timing`) is wall time: it includes LLM calls, worker queues and lock waits. Only `loop.block` says the loop itself was held.

## What blocked the loop

Measured with invented data on a Linux container (4 CPUs, Node 22, SQLite 3.50), calling the real runtime code. Absolute numbers on Apple silicon differ; the scaling (linear or quadratic) is what transfers.

### Field outliers and their causes

| Field mark                   | Cause                                                                                                                                                                                                                                      | Kind                   |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------- |
| `memory.consolidate` 26.7 s  | O(N²) cosine scan over all consolidatable memories (10.9 s at N = 2000); ran on every session switch because a pass that found no cluster was never throttled                                                                              | CPU on main thread     |
| `repo_context_map` 11.6 s    | per-file filter over 5000 symbol rows plus a PageRank whose dangling nodes looped over all nodes (14.6 s at 4000 files), plus the semantic boost's fixed 6 s timeout on the shared embedding lane                                          | CPU + embedding queue  |
| `task_harness` 12.7 s        | up to six sequential contrastive views, 1.5 s deadline each; prototype texts embed on the bulk lane behind knowledge/memory backfill                                                                                                       | embedding queue wait   |
| `switch.total` 13.3 s        | synchronous: first save after opening a large chat re-redacts and re-stringifies the whole transcript (2.7 s at 48 MB); `busy_timeout` 5000 blocks the thread while a peer process holds `sessions.db`'s write lock (both bounded, step 8) | CPU + SQLite lock wait |
| `state.broadcast` 1.5 s      | not reproduced (≤ 160 ms at 8000 messages); nested inside the switch, so a stall of the switch shows here too                                                                                                                              | —                      |
| (no mark) memory maintenance | compactor pair test re-segmented both texts per pair: 58 s at N = 1000 per category, 5 s after boot and every 6 h                                                                                                                          | CPU on main thread     |

### Sessions: what a save and a load cost

A save follows what changed, not the transcript's size. `agent/session/session-prepared-messages.ts` keeps, per message object, its redacted form, stored JSON, activity key and where `sessions.db` holds that JSON; loading a chat hands this to the parsed messages and restoring hands it on to the live ones, so the first save after opening a chat redacts, serializes and hashes only what differs. A save diffs against the stored rows by that position and reads stored JSON only for a message it cannot place, so no in-memory copy of a large transcript is held for it. The write lock covers prepared statements only: a snapshot a peer made stale is planned again outside it.

Measured with invented data, ids in the form a restore writes, one run on the container above (ms):

| Operation                                   | 4.4 MB / 1.5k msgs | 44 MB / 8k msgs | 115 MB / 20k msgs |
| ------------------------------------------- | ------------------ | --------------- | ----------------- |
| Switch-away save, dirty, nothing changed    | 205 → 49           | 1988 → 42       | 4963 → 127        |
| Switch-away save, one message appended      | 211 → 40           | 1825 → 46       | 5244 → 149        |
| Autosave, nothing changed                   | 11 → 4             | 158 → 16        | 506 → 53          |
| Autosave, one message appended              | 30 → 13            | 306 → 25        | 576 → 98          |
| Write lock held, autosave                   | 4 → 3              | 5 → 6           | 12 → 13           |
| Write lock held, peer wrote before the lock | 14 → 1             | 167 → 4         | 680 → 9           |
| Load (one parse of the stored rows)         | 20 → 29            | 264 → 269       | 902 → 868         |

What is left is the work that is the change. A chat whose last session ran live has messages whose ids a restore renames; those rows are written again once (50 such messages: 5111 → 148 ms at 115 MB). Rewriting a whole transcript, as a bulk edit or a first save of a chat never restored does, still holds the write lock for SQLite's own insert and commit (about 0.5 s at 44 MB, 1.1 s at 115 MB). The single parse of a chat that is opened again after it was released stays proportional to its size; a parsed chat is not held in memory while idle.

### Project knowledge index at 2.92 GB / 107k chunks

| Operation (max single blocking call)               | Blocks       | Root cause                                                                                                    |
| -------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------- |
| delete a 400-chunk file                            | 105 s        | per-chunk `DELETE … WHERE chunk_id = ?` on FTS5 tables where `chunk_id` is `UNINDEXED`: a full scan per chunk |
| first search after start                           | 33.6 s       | vector cache reads all 1.7 GB of `vector_json` and `JSON.parse`s it (RSS 2.3 GB)                              |
| reconcile removing 10 files                        | 24.7 s       | same per-chunk FTS delete                                                                                     |
| model switch                                       | 14.1 s       | one `DELETE … WHERE model <> ?` over all vectors                                                              |
| edit a 15-chunk file                               | 7.8 s        | same per-chunk FTS delete                                                                                     |
| warm natural-language search, word or trigram lane | ~1 s         | every FTS match joined to chunks and sorted before `LIMIT`                                                    |
| search after a write (vector cache follow)         | 538 ms       | id scan through 16 KB overflow rows                                                                           |
| vector `topIds`                                    | 477 ms       | brute-force 107k × 768 in one call                                                                            |
| backfill `nextBatch` / `countPending`              | ~300 ms      | `ORDER BY length(text)` / `SUM` over all chunks per refill; recount after every indexed file                  |
| `sourceStatus()`                                   | 248 ms       | JS path loop over all files                                                                                   |
| `COMMIT` with auto-checkpoint                      | p95 24–58 ms | checkpoint lands in a writer's commit                                                                         |

Opening the 3 GB file plus schema init costs 4 ms and is size-independent.

### Vector queue and cache on schema v5 (107k chunks, 768 dimensions)

The backfill reads its queue by chunk id in spans, keeps a watermark of what it has covered and counts the remaining chunks from two cheap totals; the vector cache loads by rowid keyset, follows the table by a rowid watermark and scores in 10 ms slices. Longest single stall of the loop, and total time (ms), same machine and data before and after:

| Operation                                                             | Before (stall / total)       | After (stall / total)      |
| --------------------------------------------------------------------- | ---------------------------- | -------------------------- |
| backfill idle check, nothing pending (each notify)                    | 105–120 / 105–120            | 0 / 0 (first run 16 / 135) |
| backfill refill + recount, 3k pending chunks, with a notify per batch | 230 + 187 per batch / 25,500 | 20 + 13 per batch / 1,770  |
| stale-model prune, 107k rows                                          | 912 / 1,220                  | 22 / 2,350                 |
| first search (load 107k vectors + score)                              | 2,557 / 2,556                | 30 / 2,357                 |
| search after a write                                                  | 571 / 571                    | 21 / 269                   |
| search after deleting a 400-chunk file                                | 762 / 762                    | 19 / 596                   |

Remaining characters are the remaining chunk count times the mean length of the rows read so far; only the ETA uses them. The residual stalls are the writer's `COMMIT` with auto-checkpoint (step 6).

### Lexical lanes, status and checkpoints on schema v5 (107k chunks, 0.8 GB)

`bm25()` reads the doclists of every term and scores every match, and an FTS5 statement cannot be cut into rowid windows (each window re-reads the doclists for its idf; a 256-row window still cost 60–120 ms). The word lane therefore bounds the _terms_: it counts each term's matches up to a posting budget (8,192 chunks, about 20 ms of scoring) and ranks only the rarest terms that fit (when none fits, the rarest term alone, so a query of one common word still finds its chunks at a cost above the budget), then filters and reads the ranked ids one batch at a time. The trigram lane reads the first 12,000 candidates in one statement; the substring scan and the unspaced-script scan run in id windows of about 10 ms with a yield between them. `status()`, `sourceStatus()` and the embedded-chunk count are cached until the file is committed to (a second read-only connection's `PRAGMA data_version`), and the family-size `dbstat` read runs on the checkpoint worker's connection. Longest event-loop stall during the call, and wall time (ms), same machine and data before and after:

| Operation                                            | Before (stall / total)  | After (stall / total) |
| ---------------------------------------------------- | ----------------------- | --------------------- |
| search, 8 common words, p50                          | 387 / 388               | 20 / 26               |
| search, 8 common words, worst of 20                  | 496 / 496               | 29 / 34               |
| search, 2 rare words, p50                            | 41 / 42                 | 18 / 19               |
| search, 2 rare words, worst of 20                    | 215 / 216               | 29 / 40               |
| search with no hit anywhere (substring scan)         | 150 / 151               | 27 / 190              |
| `sourceStatus()`, first call after a change          | 268 / 268               | 82 / 82               |
| `sourceStatus()` / `status()`, nothing changed       | 189 / 7                 | 0.3 / 0.3             |
| size-budget `dbstat` read (pass start and end)       | 613 / 614               | 2 / 597               |
| embed `COMMIT` p95 / max (11.7k-chunk ingest, drain) | 6.4–7.5 / 21–24         | 0.4 / 1.1–4.1         |
| ingest `COMMIT` p95 / max                            | 26–27 / 100–169         | 18 / 90–117           |
| ingest wall / embed-drain wall                       | 38.9–41.4 s / 3.9–4.0 s | 36.8 s / 3.0 s        |

A query whose terms all match more than 8,192 chunks leaves the word lane empty; the trigram and vector lanes carry it. A path filter that rejects nearly every one of the first 12,000 trigram candidates can leave that lane with fewer hits than exist. With both budgets lifted the lanes return exactly what the previous statements returned (340 query × filter cases compared).

### Knowledge index in a worker

`openKnowledgeIndex` picks the host from `MOKUN_KNOWLEDGE_HOST`. In `worker` mode a `KnowledgeIndexClient` on the main thread talks to `project-knowledge-worker.ts` over the extended `embeddings/worker-rpc-client.ts` (typed calls, events, reverse calls, cancel, transfer lists); the worker opens the real `ProjectKnowledgeIndex`, whose migration and checkpoint threads run nested. The embedding model, the reranker, the freshness watchers and the progress tracker stay on the main thread: the worker asks for embeddings and pause state by reverse call, and progress crosses as batched events replayed on the tracker. A crash rejects in-flight calls with `KnowledgeWorkerCrashedError`, the worker restarts with backoff (1 s doubling to 30 s) and freshness reconciles again; five crashes in ten minutes leave the index unavailable for the process. `loopback` runs the same protocol in-process with `structuredClone` on every message, so tests exercise the wire.

Measured on the 822 MB v5 copy of the benchmark index (107k chunks, fake embedder on the main thread), main-thread longest stall / wall time, two runs each:

| Phase                               | `direct`                | `worker`              |
| ----------------------------------- | ----------------------- | --------------------- |
| first call (worker spawn + DB open) | 0 ms / 5–7 ms           | 6–7 ms / 595–681 ms   |
| first search                        | 54–61 ms / 2.3 s        | 5–10 ms / 2.3–2.7 s   |
| warm search (9 runs)                | 104–113 ms / 269–322 ms | 7–12 ms / 245–302 ms  |
| ingest 200 new files with vectors   | 80–102 ms / 5.5–6.8 s   | 22–30 ms¹ / 5.6–6.3 s |
| full reconcile, 10.5k files         | 50–59 ms / 2.6–3.7 s    | 4 ms / 2.8–3.0 s      |
| process RSS at the end              | 575 MB                  | 616–672 MB            |

¹ The fake embedder computes its vectors on the main thread; the real model runs in its own worker.

`worker` is the default wherever the built entry exists; `MOKUN_KNOWLEDGE_HOST=direct` keeps the index in the runtime process. Known gaps of the worker host: a backfill interrupted by a crash resumes only at the next reconcile; live OCR / transcription activity lines of a `refresh` search do not cross from the worker; both bundles fail their build when a worker entry is missing (Tauri `sidecar-manifest.mjs`, macOS `scripts/bundle-runtime.sh`).

## Are synchronous SQLite calls in the IPC process acceptable?

For bounded statements, yes: a keyed lookup, an append, a batch of a few hundred rows inside one transaction costs well under a millisecond to tens of milliseconds, and `DatabaseSync` avoids the per-call overhead of an async binding. The failures above are not "sync SQLite" as such but **statements whose cost grows with the database** (full scans, unbounded deletes, loading every row) and **CPU loops that grow with N²**. Those block for seconds regardless of thread.

PRAGMA tuning does not move them: `synchronous = NORMAL`, `cache_size = -65536` and `mmap_size = 256 MB` changed none of the O(N) offenders beyond noise. Only checkpoint placement mattered: `wal_autocheckpoint = 0` with `wal_checkpoint(PASSIVE)` from a worker connection cut embed `COMMIT` p95 from 19.5 to 1.3 ms and ingest wall time by 19% (needs `journal_size_limit`, the WAL peaked at 546 MB).

Best practice, in order of effect:

1. **Every statement bounded** — keyed by rowid/primary key, keyset pages (`WHERE id > ? ORDER BY id LIMIT n`) instead of `OFFSET` or full sorts, counters kept instead of recounted, large deletes in rowid batches.
2. **Bounded transactions** — a batch per transaction, never one transaction per row (commit cost) and never one transaction for a whole pass (lock hold, WAL growth); yield between batches.
3. **CPU loops time-sliced** (`utils/cooperative-slice.ts`) or moved to a worker.
4. **Large, growing stores off the main thread** — the knowledge index is a write-heavy 3 GB database with its own extraction and scoring work; it belongs in a `worker_thread` with its own connection. `node:sqlite` works in workers. `memories.db` and `sessions.db` stay on the main thread with bounded statements: their per-call cost is small and their callers are synchronous.
5. **Checkpoints off the writer's path** — a worker connection runs `wal_checkpoint(PASSIVE)`; `journal_size_limit` caps the WAL.

## Target architecture

```
main thread (IPC, broadcasts, agent loop)
  ├─ memories.db / sessions.db   bounded statements only, time-sliced scans
  ├─ KnowledgeIndexClient        same API as ProjectKnowledgeIndex, every call async
  │      │  postMessage (requests, progress, priority paths, embed calls)
  ▼      ▼
knowledge worker (worker_thread)
  ├─ DatabaseSync(project-knowledge.db), schema, migrations
  ├─ extraction + chunking, sync / syncPaths / prune
  ├─ vector cache + scoring, FTS lanes
  └─ checkpoints
embedding worker (existing)  ← embed requests routed through the main thread's provider
```

The worker turns every remaining knowledge cost into latency instead of a stall; the bounded statements keep that latency low enough for interactive search.

## Plan

| #   | Step                                                                                                                                                                                                                                                                         | Owner / status                                                         | Effort  |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------- |
| 1   | Event-loop lag monitor with SQLite attribution                                                                                                                                                                                                                               | done (`event-loop-lag.ts`)                                             | —       |
| 2   | Memory consolidator + compactor time-sliced, consolidation throttled on every attempt                                                                                                                                                                                        | done                                                                   | —       |
| 3   | Repo map: symbol grouping, linear PageRank, paged codegraph reads                                                                                                                                                                                                            | done                                                                   | —       |
| 4   | Knowledge schema v5: Float32 BLOB vectors, FTS/trigram rowid = chunk id (deletes by rowid), migration in a worker, incremental vacuum                                                                                                                                        | done (knowledge size work)                                             | —       |
| 5   | Knowledge statements bounded on top of v5: keyset `nextBatch`, kept pending counters, stale-model prune in batches, paged vector-cache load + time-sliced `topIds`, vector-cache rowid-watermark follow, FTS top-k before hydrating, cached `sourceStatus`                   | done                                                                   | —       |
| 6   | Checkpoint worker + `journal_size_limit` for the knowledge DB                                                                                                                                                                                                                | done (`project-knowledge-checkpoint-host.ts`)                          | 0.5 day |
| 7   | Knowledge index hosted in a worker (`KnowledgeIndexClient` proxy, progress / control / embed bridging, restart on crash, bundling)                                                                                                                                           | done; `worker` is the default (`MOKUN_KNOWLEDGE_HOST=direct` opts out) | —       |
| 8   | `sessions.db`: a save re-does only what changed — a message keeps its redacted JSON, activity key and stored position from load through restore (`session-prepared-messages.ts`); the write lock covers prepared statements only (a stale snapshot is re-planned outside it) | done (see _Sessions_ above)                                            | —       |
| 9   | Memory: cold `loadEmbeddingsForWorkspaces` paged by rowid keyset with yields (longest stall 380 → ~30 ms at N = 2000)                                                                                                                                                        | done                                                                   | —       |
| 10  | Embedding lanes: foreground document embeds (contrastive prototypes, repo-map file docs) on the interactive lane via `EmbedOptions.lane`, kind unchanged; per-text prototype cache; contrastive views in parallel; knowledge progress broadcasts through the coalescer       | done                                                                   | —       |

Steps 5 and 6 bring every knowledge statement under 50 ms at 3 GB; step 7 makes that a structural guarantee for the largest store. Steps 8–10 close the remaining non-knowledge stalls.
