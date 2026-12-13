/**
 * Learned deadlines: how long an operation class really takes on THIS machine.
 *
 * A timeout copied from a developer's laptop is wrong on every other machine
 * (cold disks, slow language servers, remote MCP hosts). Call sites therefore
 * name an operation class, ask {@link resolveDeadline} for its deadline, and
 * report what happened through {@link recordDuration}. The model is per
 * process, not per session: it describes the machine and the servers on it,
 * so every session benefits from every other session's observations.
 *
 * Estimator (a design, not tuned values — the constants below are the
 * estimator's shape): a bounded window of recent durations per class;
 * deadline = SAFETY_FACTOR × the DEADLINE_QUANTILE of that window, clamped to
 * the caller's [floor, ceiling]. This is the retransmission-timeout idea of
 * RFC 6298 (derive the timer from observed round trips, back off on expiry)
 * with an order statistic instead of mean + deviation, because tool latencies
 * are heavy-tailed (warm vs cold) and an order statistic needs no distribution
 * assumption. Until MIN_SAMPLES exist the caller's prior (its former constant)
 * applies unchanged.
 *
 * A timed-out call is a right-censored sample: it ran at least as long as its
 * deadline. It is stored at that lower bound, so a class that keeps timing out
 * pushes its own quantile — and with it the next deadline — upward, and each
 * consecutive timeout multiplies the deadline by TIMEOUT_GROWTH (RFC 6298
 * section 5.5) until the caller's ceiling. A success ends the streak.
 */

import path from "node:path";

import { noteSuppressedError } from "./unknown-error.js";
import { readJsonStore, writeJsonStore, type VersionedDoc } from "./json-store.js";

/**
 * The quantile of recent successful durations the deadline is derived from.
 * @provenance design
 */
const DEADLINE_QUANTILE = 0.95;
/** Headroom above that quantile, so the tail past it does not time out. */
const SAFETY_FACTOR = 2;
/**
 * 1 / (1 - DEADLINE_QUANTILE): the smallest window in which the p95 is not simply the maximum.
 * @provenance derived
 */
const MIN_SAMPLES = 20;
/**
 * Samples kept per class: bounds memory and sets how fast the estimate follows drift.
 * @provenance design
 */
const WINDOW_SAMPLES = 64;
/** Deadline multiplier per consecutive timeout (RFC 6298 section 5.5 doubles the RTO). */
const TIMEOUT_GROWTH = 2;
/**
 * Classes kept; the least recently used is evicted first.
 * @provenance cap
 */
const MAX_CLASSES = 256;
/**
 * Persistence writes are coalesced; a crash loses at most this much learning.
 * @provenance design
 */
const PERSIST_DEBOUNCE_MS = 5_000;
const MAX_SEGMENT_LENGTH = 80; // @provenance cap
const STORE_SCHEMA_VERSION = 1;

declare const opClassBrand: unique symbol;
/** Structured key `op:target[:target…]`; build it with {@link opClass}, never from free text. */
export type OpClass = string & { readonly [opClassBrand]: true };

/**
 * `stalled`: cut after the call had gone silent (no output, no progress). A hang
 * says nothing about how long a success takes, so it is neither a sample nor a
 * step of the timeout backoff.
 */
export type DurationOutcome = "ok" | "timeout" | "stalled" | "error";

export interface DeadlineBounds {
  /** Lower clamp for a learned deadline (a safety cap against event-loop jitter). */
  floorMs: number;
  /** Upper clamp for a learned or backed-off deadline (what a hung peer may cost). */
  ceilingMs: number;
  /** Deadline used until MIN_SAMPLES exist: the call site's former constant. */
  priorMs: number;
}

export interface ResolvedDeadline {
  ms: number;
  /** `prior`: too few samples; `learned`: derived from the window. */
  basis: "prior" | "learned";
  samples: number;
  /** Consecutive timeouts the deadline has been multiplied for. */
  backoff: number;
}

/** Build a class key from operation + target segments (`opClass("lsp", "textDocument/hover", "tsserver")`). */
export function opClass(operation: string, ...targets: string[]): OpClass {
  const segment = (value: string): string =>
    value.replace(/[\s:]+/gu, "_").slice(0, MAX_SEGMENT_LENGTH) || "_";
  return [operation, ...targets].map(segment).join(":") as OpClass;
}

/**
 * `cut at 4000 ms (learned)` — the text a caller appends when this deadline
 * expired; `silentMs` adds how long the call had been silent at the cut.
 */
export function describeCut(deadline: ResolvedDeadline, silentMs?: number): string {
  const backoff = deadline.backoff > 0 ? `, backed off ×${TIMEOUT_GROWTH ** deadline.backoff}` : "";
  const silent =
    silentMs === undefined
      ? ""
      : `; no output for the last ${silentMs >= 1_000 ? `${Math.round(silentMs / 1_000)} s` : `${Math.round(silentMs)} ms`}`;
  return `cut at ${deadline.ms} ms (${deadline.basis}${backoff})${silent}`;
}

interface ClassState {
  samples: number[];
  timeoutStreak: number;
}

interface LatencyDoc extends VersionedDoc {
  /** Least recently used first. */
  classes: Array<{ key: string; samples: number[] }>;
}

function quantile(values: readonly number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)] ?? 0;
}

export class LatencyModel {
  private readonly classes = new Map<string, ClassState>();
  private storePath: string | undefined;
  private storeWritable = true;
  private dirty = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  resolve(key: OpClass, bounds: DeadlineBounds): ResolvedDeadline {
    const state = this.classes.get(key);
    if (state) this.touch(key, state);
    const samples = state?.samples.length ?? 0;
    const backoff = state?.timeoutStreak ?? 0;
    const ceilingMs = Math.max(bounds.ceilingMs, bounds.floorMs);
    const learned = state !== undefined && samples >= MIN_SAMPLES;
    const base = learned
      ? Math.min(
          ceilingMs,
          Math.max(bounds.floorMs, SAFETY_FACTOR * quantile(state.samples, DEADLINE_QUANTILE))
        )
      : bounds.priorMs;
    const grown =
      backoff > 0 ? Math.min(base * TIMEOUT_GROWTH ** backoff, Math.max(ceilingMs, base)) : base;
    return { ms: Math.ceil(grown), basis: learned ? "learned" : "prior", samples, backoff };
  }

  /**
   * The estimator's headroom over the slowest recorded duration of `key`, for
   * a class with fewer than MIN_SAMPLES samples (where a quantile is just the
   * maximum): undefined without samples.
   */
  worstCaseMs(key: OpClass): number | undefined {
    const samples = this.classes.get(key)?.samples;
    return samples?.length ? Math.ceil(SAFETY_FACTOR * Math.max(...samples)) : undefined;
  }

  /**
   * `timeout` durations are the deadline that cut the call (a lower bound).
   * `error` and `stalled` durations say nothing about how long a success takes
   * and are not stored; `stalled` also leaves the timeout streak as it is.
   */
  record(key: OpClass, durationMs: number, outcome: DurationOutcome): void {
    if (!Number.isFinite(durationMs) || durationMs <= 0 || outcome === "stalled") return;
    let state = this.classes.get(key);
    if (!state) {
      if (outcome === "error") return;
      state = { samples: [], timeoutStreak: 0 };
      if (this.classes.size >= MAX_CLASSES) {
        const oldest = this.classes.keys().next().value;
        if (oldest !== undefined) this.classes.delete(oldest);
      }
    }
    this.touch(key, state);
    if (outcome === "error") return;
    state.samples.push(Math.round(durationMs));
    if (state.samples.length > WINDOW_SAMPLES) state.samples.shift();
    state.timeoutStreak = outcome === "timeout" ? state.timeoutStreak + 1 : 0;
    this.markDirty();
  }

  /** Classes currently tracked (bounded by MAX_CLASSES). */
  get size(): number {
    return this.classes.size;
  }

  /** Load a persisted window from `filePath` and keep writing to it. Fail-open. */
  attachStore(filePath: string): void {
    this.storePath = filePath;
    const { doc, source } = readJsonStore<LatencyDoc>({
      path: filePath,
      schemaVersion: STORE_SCHEMA_VERSION,
      defaults: () => ({ schemaVersion: STORE_SCHEMA_VERSION, classes: [] }),
      onWarn: (message) => noteSuppressedError("learned-deadline.load", new Error(message))
    });
    this.storeWritable = source !== "downgraded";
    for (const entry of Array.isArray(doc.classes) ? doc.classes : []) {
      if (!entry || typeof entry.key !== "string" || !Array.isArray(entry.samples)) continue;
      const samples = entry.samples
        .filter((value): value is number => Number.isFinite(value) && value > 0)
        .slice(-WINDOW_SAMPLES);
      if (samples.length === 0) continue;
      this.classes.delete(entry.key);
      this.classes.set(entry.key, { samples, timeoutStreak: 0 });
    }
    while (this.classes.size > MAX_CLASSES) {
      const oldest = this.classes.keys().next().value;
      if (oldest === undefined) break;
      this.classes.delete(oldest);
    }
  }

  /** Write pending samples now (also what the debounce timer runs). */
  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.dirty || !this.storePath || !this.storeWritable) return;
    this.dirty = false;
    try {
      writeJsonStore<LatencyDoc>(this.storePath, STORE_SCHEMA_VERSION, {
        schemaVersion: STORE_SCHEMA_VERSION,
        classes: [...this.classes].map(([key, state]) => ({ key, samples: state.samples }))
      });
    } catch (error) {
      noteSuppressedError("learned-deadline.persist", error, "best-effort");
    }
  }

  private touch(key: string, state: ClassState): void {
    this.classes.delete(key);
    this.classes.set(key, state);
  }

  private markDirty(): void {
    this.dirty = true;
    if (!this.storePath || this.timer) return;
    this.timer = setTimeout(() => this.flush(), PERSIST_DEBOUNCE_MS);
    (this.timer as { unref?: () => void }).unref?.();
  }
}

let shared: LatencyModel | undefined;

/** The per-process model every call site shares. */
export function sharedLatencyModel(): LatencyModel {
  shared ??= new LatencyModel();
  return shared;
}

export function resolveDeadline(key: OpClass, bounds: DeadlineBounds): ResolvedDeadline {
  return sharedLatencyModel().resolve(key, bounds);
}

export function recordDuration(key: OpClass, durationMs: number, outcome: DurationOutcome): void {
  sharedLatencyModel().record(key, durationMs, outcome);
}

/** What a subprocess or request call site declares once: its class and the bounds of its deadline. */
export interface LearnedDeadlineSpec {
  key: OpClass;
  /** The site's former constant: the deadline until samples exist, and the floor unless `floorMs` says otherwise. */
  priorMs: number;
  /** Safety cap: what a hung peer may cost, however often it timed out before. */
  ceilingMs: number;
  floorMs?: number;
}

export interface LearnedRun {
  readonly deadline: ResolvedDeadline;
  /** Report how the call ended; only the first call counts. `timeout` is recorded at the deadline that cut it. */
  settle(outcome: DurationOutcome): void;
}

/** {@link resolveDeadline} + {@link recordDuration} as one handle, for callback-style callers. */
export function startLearnedDeadline(spec: LearnedDeadlineSpec): LearnedRun {
  const deadline = resolveDeadline(spec.key, {
    floorMs: spec.floorMs ?? spec.priorMs,
    ceilingMs: spec.ceilingMs,
    priorMs: spec.priorMs
  });
  const started = performance.now();
  let settled = false;
  return {
    deadline,
    settle(outcome) {
      if (settled) return;
      settled = true;
      recordDuration(
        spec.key,
        outcome === "timeout" ? deadline.ms : performance.now() - started,
        outcome
      );
    }
  };
}

/** Persist the shared model as `latency-model.json` inside `configDir`. */
export function persistSharedLatencyModel(configDir: string): void {
  sharedLatencyModel().attachStore(path.join(configDir, "latency-model.json"));
}
