/**
 * Size budget of the knowledge index: a warn and a stop level per index family
 * and for the whole file, checked before every file.
 *
 * A stop is a reported status, never an exception. On a lexical family
 * (chunks, word FTS, trigram) or the total it admits no NEW file — replacing an
 * indexed file barely grows the index and deletions always run. On the
 * embeddings family or the total it pauses the vector backfill; the lexical
 * lanes keep working. A warn is only reported.
 *
 * The total (pages in use) is three PRAGMAs, so it is read before every file.
 * Per-family bytes come from `dbstat`, which reads every page, so they are
 * measured at the start and end of a pass and again only once the live bytes
 * moved by a step since the last measurement. A reader may answer later (the
 * checkpoint worker scans on its own connection): a check then judges with the
 * last answer, and the verdict is judged again when the new one arrives.
 */

import type { DatabaseSync } from "node:sqlite";

import { noteSuppressedError } from "../utils/unknown-error.js";
import { readKnowledgeFamilies } from "./project-knowledge-families.js";
import { readLiveBytes } from "./project-knowledge-footprint.js";
import type { FolderIndexBudget } from "./project-knowledge-progress-types.js";
import type {
  KnowledgeBudgetConfig,
  KnowledgeBudgetEntry,
  KnowledgeBudgetFamily,
  KnowledgeBudgetLevel,
  KnowledgeBudgetLimit,
  KnowledgeBudgetOverrides,
  KnowledgeBudgetScope,
  KnowledgeBudgetVerdict,
  KnowledgeFamilyBytes
} from "./project-knowledge-types.js";

/**
 * Bytes in a mebibyte.
 * @provenance derived
 */
const MIB = 1024 * 1024;
/**
 * Bytes in a gibibyte.
 * @provenance derived
 */
const GIB = 1024 * MIB;

/**
 * Live-byte movement since the last `dbstat` read that triggers the next one.
 * @provenance design
 */
export const BUDGET_MEASURE_STEP_BYTES = 64 * MIB;

/**
 * Defaults, from the measured cost of a fully embedded chunk (Float32 vectors,
 * contentless FTS and trigram): vector 4.16 KiB, chunk row + indexes 2.3 KiB,
 * word FTS 0.69 KiB, trigram 0.77 KiB — 7.9 KiB together, 3.8 KiB without the
 * vector. In chunks (limit ÷ per-chunk cost):
 *
 *   embeddings  warn 1 GiB   → 252k     stop 1.5 GiB → 378k
 *   chunks      warn 768 MiB → 342k     stop 1 GiB   → 456k
 *   word FTS    warn 256 MiB → 380k     stop 384 MiB → 570k
 *   trigram     warn 256 MiB → 340k     stop 384 MiB → 511k
 *   total       warn 2 GiB   → 265k     stop 3 GiB   → 398k (fully embedded)
 *
 * Vectors are the costliest and the only optional family, so they reach their
 * stop first (≈378k chunks) and the backfill pauses; the total follows
 * (≈398k) and admits no new file. A lexical-only index never meets the total:
 * the chunks family stops it at ≈456k chunks, about 1.7 GiB.
 */
export const DEFAULT_KNOWLEDGE_BUDGET: KnowledgeBudgetConfig = {
  embeddings: { warnBytes: GIB, stopBytes: 1.5 * GIB },
  chunks: { warnBytes: 768 * MIB, stopBytes: GIB },
  wordFts: { warnBytes: 256 * MIB, stopBytes: 384 * MIB },
  trigram: { warnBytes: 256 * MIB, stopBytes: 384 * MIB },
  total: { warnBytes: 2 * GIB, stopBytes: 3 * GIB }
};

const FAMILIES: readonly KnowledgeBudgetFamily[] = ["embeddings", "chunks", "wordFts", "trigram"];
const SCOPES: readonly KnowledgeBudgetScope[] = [...FAMILIES, "total"];
const SCOPE_LABEL: Record<KnowledgeBudgetScope, string> = {
  embeddings: "embeddings",
  chunks: "chunks",
  wordFts: "word FTS",
  trigram: "trigram",
  total: "total"
};

function usable(bytes: unknown): bytes is number {
  return typeof bytes === "number" && bytes > 0;
}

/**
 * `overrides` laid over `base`. A value that is not a positive number is
 * ignored; when the two levels cross, the one that was not given moves.
 */
export function resolveKnowledgeBudget(
  overrides?: KnowledgeBudgetOverrides,
  base: KnowledgeBudgetConfig = DEFAULT_KNOWLEDGE_BUDGET
): KnowledgeBudgetConfig {
  const resolved = { ...base };
  for (const scope of SCOPES) {
    const given = overrides?.[scope];
    if (!given) continue;
    let { warnBytes, stopBytes } = base[scope];
    if (usable(given.warnBytes)) warnBytes = given.warnBytes;
    if (usable(given.stopBytes)) stopBytes = given.stopBytes;
    if (warnBytes > stopBytes) {
      if (usable(given.stopBytes)) warnBytes = stopBytes;
      else stopBytes = warnBytes;
    }
    resolved[scope] = { warnBytes, stopBytes };
  }
  return resolved;
}

function levelOf(bytes: number | null, limit: KnowledgeBudgetLimit): KnowledgeBudgetLevel {
  if (bytes === null) return "ok";
  if (bytes >= limit.stopBytes) return "stop";
  return bytes >= limit.warnBytes ? "warn" : "ok";
}

function formatSize(bytes: number): string {
  return bytes >= GIB
    ? `${Math.round((bytes / GIB) * 10) / 10} GiB`
    : `${Math.round(bytes / MIB)} MiB`;
}

function fillRatio(entry: KnowledgeBudgetEntry): number {
  return (entry.bytes ?? 0) / entry.stopBytes;
}

/**
 * The entry that explains the verdict: a stop that refuses new files first,
 * then a stop that pauses vectors, then a warn; the fullest of its kind.
 */
export function leadingBudgetEntry(
  entries: readonly KnowledgeBudgetEntry[]
): KnowledgeBudgetEntry | null {
  const fullest = (list: KnowledgeBudgetEntry[]) =>
    list.reduce<KnowledgeBudgetEntry | null>(
      (best, entry) => (best && fillRatio(best) >= fillRatio(entry) ? best : entry),
      null
    );
  const stops = entries.filter((entry) => entry.level === "stop");
  return (
    fullest(stops.filter((entry) => entry.scope !== "embeddings")) ??
    fullest(stops) ??
    fullest(entries.filter((entry) => entry.level === "warn"))
  );
}

function reasonOf(entry: KnowledgeBudgetEntry | null): string | null {
  if (!entry || entry.bytes === null) return null;
  const used = `${SCOPE_LABEL[entry.scope]} ${formatSize(entry.bytes)} of`;
  return entry.level === "stop"
    ? `index size budget reached (${used} ${formatSize(entry.stopBytes)})`
    : `index size budget nearly reached (${used} ${formatSize(entry.stopBytes)})`;
}

export interface MeasuredKnowledgeBytes {
  /** Null when this SQLite build has no `dbstat`: only the total is judged. */
  families: Pick<KnowledgeFamilyBytes, KnowledgeBudgetFamily> | null;
  liveBytes: number;
}

/** The verdict for given byte counts — pure. */
export function judgeKnowledgeBudget(
  config: KnowledgeBudgetConfig,
  measured: MeasuredKnowledgeBytes
): KnowledgeBudgetVerdict {
  const entries = SCOPES.map((scope): KnowledgeBudgetEntry => {
    const bytes = scope === "total" ? measured.liveBytes : (measured.families?.[scope] ?? null);
    return { scope, bytes, level: levelOf(bytes, config[scope]), ...config[scope] };
  });
  const stopped = (scope: KnowledgeBudgetScope) =>
    entries.some((entry) => entry.scope === scope && entry.level === "stop");
  const levels = entries.map((entry) => entry.level);
  return {
    level: levels.includes("stop") ? "stop" : levels.includes("warn") ? "warn" : "ok",
    entries,
    admitNewFiles: !SCOPES.some((scope) => scope !== "embeddings" && stopped(scope)),
    pauseVectors: stopped("embeddings") || stopped("total"),
    reason: reasonOf(leadingBudgetEntry(entries))
  };
}

/** The progress tracker's view of a verdict; null while everything is within budget. */
export function toFolderIndexBudget(verdict: KnowledgeBudgetVerdict): FolderIndexBudget | null {
  const entry = leadingBudgetEntry(verdict.entries);
  if (!entry || entry.bytes === null) return null;
  return {
    level: entry.level,
    scope: entry.scope,
    bytes: entry.bytes,
    limitBytes: entry.level === "stop" ? entry.stopBytes : entry.warnBytes
  };
}

/** A `dbstat` read; null without `dbstat`. */
type FamilyRead = { families: KnowledgeFamilyBytes } | null;

export interface KnowledgeBudgetMonitorOptions {
  /** Index-wide overrides over {@link DEFAULT_KNOWLEDGE_BUDGET}. */
  budget?: KnowledgeBudgetOverrides | undefined;
  stepBytes?: number | undefined;
  /** `dbstat` reader, inline or answered later; the inline page scan by default. */
  readFamilies?: ((db: DatabaseSync) => FamilyRead | Promise<FamilyRead>) | undefined;
}

/** One index's budget state: when to measure, and the latest verdict. */
export class KnowledgeBudgetMonitor {
  private readonly base: KnowledgeBudgetConfig;
  private config: KnowledgeBudgetConfig;
  private readonly stepBytes: number;
  private readonly readFamilies: NonNullable<KnowledgeBudgetMonitorOptions["readFamilies"]>;
  private families: MeasuredKnowledgeBytes["families"] = null;
  private measuredAtBytes: number | null = null;
  private liveBytes = 0;
  /** The read in flight; one at a time, the next check after it asks again. */
  private pending: Promise<void> | null = null;
  private latest: KnowledgeBudgetVerdict | undefined;
  /** `dbstat` reads so far. */
  familyReads = 0;

  constructor(
    private readonly db: DatabaseSync,
    options: KnowledgeBudgetMonitorOptions = {}
  ) {
    this.base = resolveKnowledgeBudget(options.budget);
    this.config = this.base;
    this.stepBytes = usable(options.stepBytes) ? options.stepBytes : BUDGET_MEASURE_STEP_BYTES;
    this.readFamilies = options.readFamilies ?? ((db) => readKnowledgeFamilies(db));
  }

  /** Overrides for the passes that follow (a sync's own option) over the index-wide ones. */
  useOverrides(overrides?: KnowledgeBudgetOverrides): void {
    this.config = resolveKnowledgeBudget(overrides, this.base);
  }

  /** The last verdict; absent before the first check. */
  summary(): KnowledgeBudgetVerdict | undefined {
    return this.latest;
  }

  /**
   * Judge the index now. Family bytes are re-read when `measure` asks (pass
   * start and end), at the first call, and once the live bytes moved by a step
   * — shrinking counts, so a stop lifts after deletions. Fails open: a database
   * that cannot be read leaves the last verdict (or `ok`) standing.
   */
  check(options: { measure?: boolean } = {}): KnowledgeBudgetVerdict {
    try {
      const liveBytes = readLiveBytes(this.db);
      this.liveBytes = liveBytes;
      const moved =
        this.measuredAtBytes === null ||
        Math.abs(liveBytes - this.measuredAtBytes) >= this.stepBytes;
      if ((options.measure || moved) && !this.pending) {
        this.familyReads += 1;
        this.read();
        this.measuredAtBytes = liveBytes;
      }
      this.latest = this.judge();
    } catch (error) {
      noteSuppressedError("project-knowledge-budget.check", error, "best-effort");
    }
    return (this.latest ??= judgeKnowledgeBudget(this.config, { families: null, liveBytes: 0 }));
  }

  /** {@link check} with fresh family bytes: waits for a read in flight, then for a new one. */
  async measure(): Promise<KnowledgeBudgetVerdict> {
    await this.pending;
    this.check({ measure: true });
    await this.pending;
    return this.check();
  }

  private judge(): KnowledgeBudgetVerdict {
    return judgeKnowledgeBudget(this.config, {
      families: this.families,
      liveBytes: this.liveBytes
    });
  }

  private read(): void {
    const answer = this.readFamilies(this.db);
    if (!(answer instanceof Promise)) {
      this.families = answer?.families ?? null;
      return;
    }
    this.pending = answer
      .then(
        (read) => {
          this.families = read?.families ?? null;
          this.latest = this.judge();
        },
        (error: unknown) =>
          noteSuppressedError("project-knowledge-budget.read", error, "best-effort")
      )
      .finally(() => {
        this.pending = null;
      });
  }
}
