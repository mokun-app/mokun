/**
 * KV-cache ground truth from a Cache-Hunter session DB — the single
 * implementation. `scripts/kv-cache-truth.mjs` is a shim onto this module,
 * so there is no second copy of the SQL to drift out of date.
 *
 * Families are recognised by a literal marker from the live prompt. That
 * coupling is real and load-bearing: change a prompt text and the family
 * quietly folds into `main`, so `PROMPT_FAMILY_MARKERS` carries the source file
 * of each marker and `kv-cache-truth.test.ts` asserts it still occurs there.
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { unknownErrorMessage } from "../utils/unknown-error.js";

export interface KvCacheRequestTruth {
  ts: number;
  status: number;
  durationMs: number;
  bodyLen: number;
  toolChoice: string;
  nTools: number;
  kwargs: string;
  /** Digest of the wire `tools` array — the front of the cached prefix. */
  toolBlockHash: string;
  family: string;
  cacheN: number | null;
  promptN: number | null;
  reusePercent: number | null;
}

export interface KvCacheFamilyAgg {
  family: string;
  requestCount: number;
  promptTokens: number;
  cachedTokens: number;
  reusePercent: number;
  durationMs: number;
}

export interface KvCacheTruthSummary {
  dbPath: string;
  cutoffMs: number;
  /** Exclusive upper bound when slicing a per-task window (0 = open-ended). */
  endMs: number;
  requestCount: number;
  requestsWithTimings: number;
  totalCachedTokens: number;
  totalPrefilledTokens: number;
  /** Reuse gesamt — primary scorecard number. */
  reusePercent: number;
  /** Kalte Requests (cache_n = 0). */
  coldRequestCount: number;
  coldByFamily: Record<string, number>;
  /** Requests je Prompt-Familie. */
  families: KvCacheFamilyAgg[];
  /** chat_template_kwargs Varianten (Ziel: 1). */
  kwargsVariantCount: number;
  kwargsVariants: string[];
  /**
   * Distinct tool blocks on the wire (Ziel: 1 pro Session).
   *
   * The tool schema sits at the very front of the prefix, so it is byte-stable
   * or it is worthless — one changed character is a full cold prefill (Lauf Q
   * req 33: `≥` → U+FFFD). The audit checked this by hand ("0 Flaps über 43
   * Requests"); this makes it a number every run reports.
   *
   * Scope: counted over the whole window. For a single task that IS the
   * session invariant; across a multi-task pack it also counts legitimately
   * different surfaces, so gate on the per-task `tool_block_variants_max`
   * oracle unless every selected task shares one surface.
   */
  toolBlockVariantCount: number;
  /**
   * Weighted reuse over the last successful requests with timings.
   *
   * Capture 4 (20260815194313): after a structural fold, subsequent main
   * requests recovered to 90–100% reuse (cache_n climbing through 40k–97k).
   * Capture 3 stayed pinned at ~13,660 cached tokens. The late window is how
   * those two look different without guessing a per-request floor.
   */
  lateWindowReusePercent: number;
  lateWindowRequestCount: number;
  non200Count: number;
  requests: KvCacheRequestTruth[];
}

/** Utility / side-call families that must stay warm (append-turns), never cold. */
export const UTILITY_PROMPT_FAMILIES = [
  "web-digest",
  "research-planner",
  "bridge-append",
  "bridge-side",
  "loop-recovery"
] as const;

/** Last-N successful requests used for the late-window reuse score. */
export const LATE_WINDOW_REQUESTS = 10;

/**
 * Utility prompt families and the literal that identifies them on the wire.
 * `sourceFile` is repo-relative and test-enforced — it is the only thing
 * standing between a reworded prompt and a family disappearing from the report.
 */
export const PROMPT_FAMILY_MARKERS: ReadonlyArray<{
  family: string;
  marker: string;
  sourceFile: string;
}> = [
  {
    family: "bridge-append",
    marker: "CONTEXT BRIDGE TURN",
    sourceFile: "packages/runtime/src/agent/orchestrator/context-bridge-render.ts"
  },
  {
    family: "bridge-side",
    marker: "You are a context bridge agent",
    sourceFile: "packages/runtime/src/agent/orchestrator/history/history-compaction-bridge.ts"
  },
  {
    family: "loop-recovery",
    marker: "senior engineering lead reviewing",
    sourceFile: "packages/runtime/src/agent/orchestrator/loop-recovery.ts"
  },
  {
    family: "web-digest",
    marker: "extract the parts of a web page",
    sourceFile: "packages/runtime/src/tools/definitions/handlers/web-digest.ts"
  },
  {
    family: "research-planner",
    marker: "You plan web research, in depth",
    sourceFile: "packages/runtime/src/tools/definitions/handlers/deep-research-planner.ts"
  },
  {
    family: "research-planner",
    marker: "You review deep-research coverage",
    sourceFile: "packages/runtime/src/tools/definitions/handlers/deep-research-planner.ts"
  }
];

/** SQL `case` that classifies a request body into a prompt family. */
export function promptFamilySqlCase(bodyColumn = "rq.body"): string {
  const branches = PROMPT_FAMILY_MARKERS.map(
    ({ family, marker }) => `when ${bodyColumn} like '%${marker}%' then '${family}'`
  );
  return `case ${branches.join("\n                 ")}\n                 else 'main' end`;
}

export function summarizeLateWindowReuse(
  requests: KvCacheRequestTruth[],
  windowSize = LATE_WINDOW_REQUESTS
): { reusePercent: number; requestCount: number } {
  const succeeded = requests.filter(
    (request) => request.status === 200 && request.cacheN !== null && request.promptN !== null
  );
  const window = succeeded.slice(-Math.max(1, windowSize));
  let cached = 0;
  let prefilled = 0;
  for (const request of window) {
    cached += request.cacheN ?? 0;
    prefilled += request.promptN ?? 0;
  }
  return {
    requestCount: window.length,
    reusePercent: (100 * cached) / Math.max(1, cached + prefilled)
  };
}

function timingsOf(responseBody: string): { cache: number; prompt: number } | null {
  let out: { cache: number; prompt: number } | null = null;
  const re = /"cache_n":(\d+),"prompt_n":(\d+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(responseBody)) !== null) {
    out = { cache: Number(m[1]), prompt: Number(m[2]) };
  }
  return out;
}

const FIELD_SEPARATOR = "\u0001";
const ROW_SEPARATOR = "\u0002";

/** The chat rows of the window as one delimited string. */
function queryRequestRows(dbPath: string, cutoffMs: number, endMs: number): string {
  const endClause = endMs > 0 ? ` and rq.timestamp <= ${Number(endMs)}` : "";
  const sql = `select rq.timestamp, rs.status_code, rs.duration_ms, length(rq.body),
            json_extract(rq.body,'$.tool_choice'),
            json_array_length(coalesce(json_extract(rq.body,'$.tools'),'[]')),
            json_extract(rq.body,'$.chat_template_kwargs'),
            coalesce(json_extract(rq.body,'$.tools'),''),
            ${promptFamilySqlCase()},
            replace(replace(rs.body,char(10),' '),char(13),' ')
       from requests rq join responses rs on rs.request_id = rq.id
      where rq.path like '%chat%' and rq.timestamp > ${Number(cutoffMs) || 0}${endClause}
      order by rq.timestamp`;

  let raw: string;
  try {
    raw = execFileSync(
      "sqlite3",
      ["-newline", ROW_SEPARATOR, "-separator", FIELD_SEPARATOR, dbPath, sql],
      {
        encoding: "utf8",
        maxBuffer: 1024 * 1024 * 1024
      }
    );
  } catch (error) {
    const message = unknownErrorMessage(error);
    throw new Error(`kv-cache-truth: sqlite3 failed on ${dbPath}: ${message}`);
  }
  return raw;
}

function parseRequestRows(raw: string): KvCacheRequestTruth[] {
  const requests: KvCacheRequestTruth[] = [];
  for (const row of raw.split(ROW_SEPARATOR)) {
    if (!row.trim()) continue;
    const [ts, status, dur, bodyLen, toolChoice, nTools, kwargs, toolsJson, family, responseBody] =
      row.split(FIELD_SEPARATOR);
    const timings = timingsOf(responseBody ?? "");
    const cacheN = timings?.cache ?? null;
    const promptN = timings?.prompt ?? null;
    const reusePercent =
      timings && timings.cache + timings.prompt > 0
        ? (100 * timings.cache) / (timings.cache + timings.prompt)
        : null;
    requests.push({
      ts: Number(ts),
      status: Number(status),
      durationMs: Number(dur),
      bodyLen: Number(bodyLen),
      toolChoice: toolChoice || "-",
      nTools: Number(nTools),
      kwargs: kwargs || "-",
      toolBlockHash: toolsJson
        ? createHash("sha1").update(toolsJson).digest("hex").slice(0, 12)
        : "-",
      family: family || "main",
      cacheN,
      promptN,
      reusePercent
    });
  }
  return requests;
}

/** Totals, per-family sums and cold requests over the requests that report timings. */
function sumTimings(requests: readonly KvCacheRequestTruth[]) {
  let totalCached = 0;
  let totalPrefilled = 0;
  let withTimings = 0;
  const perFamily = new Map<string, { n: number; prompt: number; cache: number; dur: number }>();
  const coldByFamily: Record<string, number> = {};
  let coldRequestCount = 0;

  for (const r of requests) {
    if (r.cacheN === null || r.promptN === null) continue;
    withTimings += 1;
    totalCached += r.cacheN;
    totalPrefilled += r.promptN;
    const agg = perFamily.get(r.family) ?? { n: 0, prompt: 0, cache: 0, dur: 0 };
    agg.n += 1;
    agg.prompt += r.promptN;
    agg.cache += r.cacheN;
    agg.dur += r.durationMs;
    perFamily.set(r.family, agg);
    if (r.cacheN === 0) {
      coldRequestCount += 1;
      coldByFamily[r.family] = (coldByFamily[r.family] ?? 0) + 1;
    }
  }
  return { totalCached, totalPrefilled, withTimings, perFamily, coldByFamily, coldRequestCount };
}

export function collectKvCacheTruth(dbPath: string, cutoffMs = 0, endMs = 0): KvCacheTruthSummary {
  const requests = parseRequestRows(queryRequestRows(dbPath, cutoffMs, endMs));

  if (requests.length === 0) {
    throw new Error(`kv-cache-truth: no chat requests after cutoff ${cutoffMs} in ${dbPath}`);
  }

  const { totalCached, totalPrefilled, withTimings, perFamily, coldByFamily, coldRequestCount } =
    sumTimings(requests);

  // Only successful requests describe the wire we care about: a 502 carries no
  // kwargs, and counting its "-" as a second variant fails `--max-kwargs-variants 1`
  // for a reason that has nothing to do with prompt stability.
  const succeeded = requests.filter((r) => r.status === 200);
  const kwargsVariants = [...new Set(succeeded.map((r) => r.kwargs))];
  // Warm side calls (`tool_choice: "none"`) deliberately send the same block,
  // so they count too — that identity is the whole point of 6-19.
  const toolBlockVariants = [
    ...new Set(succeeded.map((r) => r.toolBlockHash).filter((hash) => hash !== "-"))
  ];
  const families: KvCacheFamilyAgg[] = [...perFamily.entries()]
    .map(([family, a]) => ({
      family,
      requestCount: a.n,
      promptTokens: a.prompt,
      cachedTokens: a.cache,
      reusePercent: (100 * a.cache) / Math.max(1, a.cache + a.prompt),
      durationMs: a.dur
    }))
    .sort((a, b) => b.promptTokens - a.promptTokens);

  const lateWindow = summarizeLateWindowReuse(requests);

  return {
    dbPath,
    cutoffMs,
    endMs,
    requestCount: requests.length,
    requestsWithTimings: withTimings,
    totalCachedTokens: totalCached,
    totalPrefilledTokens: totalPrefilled,
    reusePercent: (100 * totalCached) / Math.max(1, totalCached + totalPrefilled),
    coldRequestCount,
    coldByFamily,
    families,
    kwargsVariantCount: kwargsVariants.length,
    kwargsVariants,
    toolBlockVariantCount: toolBlockVariants.length,
    lateWindowReusePercent: lateWindow.reusePercent,
    lateWindowRequestCount: lateWindow.requestCount,
    non200Count: requests.filter((r) => r.status !== 200).length,
    requests
  };
}

/** Cold utility requests that violate warm-side-call invariants. */
export function coldUtilityFamilyHits(
  summary: KvCacheTruthSummary,
  families: readonly string[] = UTILITY_PROMPT_FAMILIES
): Record<string, number> {
  const hits: Record<string, number> = {};
  for (const family of families) {
    const n = summary.coldByFamily[family] ?? 0;
    if (n > 0) hits[family] = n;
  }
  return hits;
}
