/**
 * Tier 1 of the platform services: the bundled `mokun-platform` helper
 * (macOS: Vision / PDFKit / Speech / AVFoundation) — JSON in, JSON out,
 * versioned contract — and the concurrency cap every platform job shares.
 * This is the only module that spawns the helper.
 */

import { existsSync } from "node:fs";

import { execFileInProcessGroup } from "../../platform/process-group.js";
import { resolveTool, toolExecOptions } from "../../utils/bundled-tools.js";
import { opClass, type LearnedDeadlineSpec } from "../../utils/learned-deadline.js";
import { currentToolCallSignal } from "../../utils/tool-call-context.js";

export const PLATFORM_HELPER_NAME = "mokun-platform";
export const PLATFORM_CONTRACT_VERSION = 1;
/**
 * Helper call deadline: the prior of a learned subcommand, the fixed value of the others.
 * @provenance prior
 */
const HELPER_PRIOR_MS = 120_000;
/**
 * Safety cap of a learned or backed-off helper deadline: what a hung helper may cost one call.
 * @provenance cap
 */
const HELPER_CEILING_MS = 600_000;
const MAX_CONCURRENT_JOBS = 2;

export type PlatformSubcommand =
  | "ocr"
  | "rasterize-pdf"
  | "transcribe"
  | "decode-image"
  | "iwork-export"
  | "pdf-edit"
  | "encode-video";

export interface PlatformCapability {
  available: boolean;
  engine?: string;
  languages?: string[];
  /** `encode-video`: the helper writes an AAC track from a soundtrack WAV (`audio` in its request). */
  audio?: boolean;
  reason?: string;
}

export type PlatformCapabilities = Record<PlatformSubcommand, PlatformCapability>;

// ── Concurrency cap ─────────────────────────────────────────────────────────

let running = 0;
const waiters: Array<() => void> = [];

/**
 * A slot for one job. A released slot passes straight to the next waiter, so
 * a newcomer can never slip in between and exceed the cap. A cancelled tool
 * call stops waiting at once instead of queueing behind long jobs.
 */
function acquireSlot(signal: AbortSignal | undefined): Promise<void> {
  if (running < MAX_CONCURRENT_JOBS) {
    running += 1;
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("platform job cancelled while waiting for a slot"));
      return;
    }
    const grant = (): void => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    };
    const onAbort = (): void => {
      const index = waiters.indexOf(grant);
      if (index >= 0) waiters.splice(index, 1);
      reject(new Error("platform job cancelled while waiting for a slot"));
    };
    waiters.push(grant);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function releaseSlot(): void {
  const next = waiters.shift();
  if (next) next();
  else running -= 1;
}

export async function withSlot<T>(job: () => Promise<T>): Promise<T> {
  await acquireSlot(currentToolCallSignal());
  try {
    return await job();
  } finally {
    releaseSlot();
  }
}

// ── Helper ──────────────────────────────────────────────────────────────────

export function helperPath(): string | null {
  const override = process.env.MOKUN_PLATFORM_HELPER?.trim();
  if (override) return existsSync(override) ? override : null;
  const resolved = resolveTool(PLATFORM_HELPER_NAME);
  return resolved !== PLATFORM_HELPER_NAME && existsSync(resolved) ? resolved : null;
}

/** Subcommands that run per document read and so repeat often enough to learn their deadline. */
const LEARNED_SUBCOMMANDS: ReadonlySet<string> = new Set(["ocr", "rasterize-pdf"]);

/**
 * Deadline of a subcommand. Calls of one subcommand differ in size (pages per
 * call), so the class mixes them; the prior is also its floor, which makes
 * learning only ever extend the deadline of a slow machine. The rest (iWork
 * export, PDF edit) are user-requested one-offs and keep the fixed prior.
 */
function helperDeadline(subcommand: string): number | LearnedDeadlineSpec {
  return LEARNED_SUBCOMMANDS.has(subcommand)
    ? {
        key: opClass("platform", subcommand),
        priorMs: HELPER_PRIOR_MS,
        ceilingMs: HELPER_CEILING_MS
      }
    : HELPER_PRIOR_MS;
}

/** `timeout`: a fixed ms for a one-off probe or a job that scales with its input, else {@link helperDeadline}. */
export async function callHelper<T>(
  subcommand: PlatformSubcommand | "capabilities",
  request: Record<string, unknown>,
  timeout: number | LearnedDeadlineSpec = helperDeadline(subcommand),
  /** Send the request on stdin — for secrets (PDF passwords), which must not appear in the process list. */
  viaStdin = false
): Promise<T> {
  const helper = helperPath();
  if (!helper) throw new Error(`${PLATFORM_HELPER_NAME} is not installed`);
  let stdout: string;
  try {
    // Own process group: a timeout, a cancelled tool call or the runtime's exit
    // stops the helper and anything it started — it never outlives its caller.
    ({ stdout } = await execFileInProcessGroup(
      helper,
      [subcommand, viaStdin ? "-" : JSON.stringify(request)],
      {
        env: toolExecOptions().env,
        timeout,
        maxBuffer: 64 * 1024 * 1024,
        signal: currentToolCallSignal(),
        ...(viaStdin ? { input: JSON.stringify(request) } : {})
      }
    ));
  } catch (error) {
    // The helper reports a failure as `{ok:false, error}` on stdout and exits 1 — keep its sentence.
    const printed = (error as { stdout?: unknown }).stdout;
    const reported =
      typeof printed === "string" && printed.trim().startsWith("{")
        ? (JSON.parse(printed) as { error?: unknown }).error
        : undefined;
    if (typeof reported === "string" && reported) throw new Error(reported);
    throw error;
  }
  const parsed = JSON.parse(stdout) as { version?: number; ok?: boolean; error?: string } & T;
  if (parsed.version !== PLATFORM_CONTRACT_VERSION) {
    throw new Error(`${PLATFORM_HELPER_NAME} contract v${String(parsed.version)} is not supported`);
  }
  if (parsed.ok === false) throw new Error(parsed.error ?? `${subcommand} failed`);
  return parsed;
}

/** Whether the helper binary is installed (sync; capabilities say what it can do). */
export function platformHelperInstalled(): boolean {
  return helperPath() !== null;
}
