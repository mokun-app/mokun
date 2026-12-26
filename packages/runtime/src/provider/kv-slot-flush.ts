/**
 * llama-server KV slot plane — erase / save / restore at session boundaries.
 *
 * With `total_slots: 1`, switching chats leaves the previous conversation in
 * the slot. The SOTA pattern (llama.cpp `--slot-save-path`) is:
 *   1. save the leaving session's KV to a file named by session id
 *   2. restore the entering session's file when present
 *   3. otherwise erase so the next turn skips LCP/checkpoint walks on foreign state
 *
 * Requires the server started with `--slot-save-path` (e.g. `~/llama-slots`).
 * Soft-fails for remote providers and stacks without the slot API.
 *
 * @see https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md
 * @see https://github.com/ggml-org/llama.cpp/discussions/20572
 */

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  IDLE_WAIT_MS,
  type LlamaKvSlotActionResult,
  type LlamaKvSlotRequestOptions,
  UNAVAILABLE_PREFIX,
  gateLoopback,
  llamaSlotFile,
  postLlamaSlotAction,
  resolveFetch,
  waitForLlamaSlotsIdle
} from "../local-engine/llama-slot-client.js";

export type KvSlotTransitionOutcome = "restored" | "erased" | "noop";

type ExistsSyncLike = (path: string) => boolean;

const DEFAULT_SLOT_SAVE_DIRNAME = "llama-slots";

/** True unless explicitly disabled via `MOKUN_KV_SLOT_FLUSH=0`. */
export function isKvSlotFlushEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.MOKUN_KV_SLOT_FLUSH?.trim().toLowerCase();
  if (raw === "0" || raw === "false" || raw === "off") return false;
  return true;
}

/**
 * Persist KV across session switches via save/restore.
 * Off → erase-only (previous behavior). Requires server `--slot-save-path`.
 */
export function isKvSlotPersistEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (!isKvSlotFlushEnabled(env)) return false;
  const raw = env.MOKUN_KV_SLOT_PERSIST?.trim().toLowerCase();
  if (raw === "0" || raw === "false" || raw === "off") return false;
  return true;
}

/** Expand `~/…` the same way shell users write `--slot-save-path ~/llama-slots`. */
export function expandHomePath(raw: string, home: string = homedir()): string {
  const trimmed = raw.trim();
  if (trimmed === "~") return home;
  if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    return path.join(home, trimmed.slice(2));
  }
  return trimmed;
}

/**
 * Local directory mirroring llama-server `--slot-save-path`.
 * Override with `MOKUN_LLAMA_SLOT_SAVE_PATH`; default `~/llama-slots`.
 */
export function resolveLlamaSlotSaveDir(
  env: NodeJS.ProcessEnv = process.env,
  home: string = homedir()
): string {
  const configured = env.MOKUN_LLAMA_SLOT_SAVE_PATH?.trim();
  if (configured) return expandHomePath(configured, home);
  return path.join(home, DEFAULT_SLOT_SAVE_DIRNAME);
}

/**
 * Stable, path-safe filename for a Mokun session inside `--slot-save-path`.
 * An id the mapping would alter gets a hash of the original appended, so two
 * ids differing only in unsafe characters never share a slot file.
 */
export function sessionSlotFilename(sessionId: string): string {
  const safe =
    sessionId
      .replace(/[^A-Za-z0-9._-]/g, "_")
      .replace(/\.\./g, "_")
      .slice(0, 128) || "unknown";
  if (safe === sessionId) return `mokun-${safe}.bin`;
  const digest = createHash("sha256").update(sessionId).digest("hex").slice(0, 8);
  return `mokun-${safe}-${digest}.bin`;
}

export function isKvSlotAuthorizationError(error: string | undefined): boolean {
  return Boolean(error && /^unauthorized \((?:401|403)\)/i.test(error));
}

/**
 * KV persistence is an optimization. A local proxy may require credentials;
 * classify that separately so callers can enter one bounded degraded state
 * rather than retrying and logging an opaque HTTP error every turn.
 */
export function isKvSlotExpectedSoftFail(error: string | undefined): boolean {
  if (!error) return false;
  if (isKvSlotAuthorizationError(error)) return true;
  return error.startsWith("unsupported") || error.startsWith(UNAVAILABLE_PREFIX);
}

export function logKvSlotFailure(context: string, error: string | undefined): void {
  if (!error) return;
  if (isKvSlotExpectedSoftFail(error)) {
    console.debug(`[kv-slot] ${context}: ${error}`);
    return;
  }
  console.warn(`[kv-slot] ${context}: ${error}`);
}

function isSlotPersistUnavailable(error: string | undefined): boolean {
  if (!error) return false;
  return error.startsWith("unsupported");
}

export function sessionSlotFilePath(
  sessionId: string,
  env: NodeJS.ProcessEnv = process.env,
  home: string = homedir()
): string {
  return path.join(resolveLlamaSlotSaveDir(env, home), sessionSlotFilename(sessionId));
}

export function hasLlamaSlotSaveFile(
  sessionId: string,
  options: {
    env?: NodeJS.ProcessEnv;
    home?: string;
    existsSyncImpl?: ExistsSyncLike;
  } = {}
): boolean {
  const filePath = sessionSlotFilePath(sessionId, options.env ?? process.env, options.home);
  const exists = options.existsSyncImpl ?? existsSync;
  try {
    return exists(filePath);
  } catch (error) {
    noteSuppressedError("kv-slot-flush.hasLlamaSlotSaveFile", error, "probe");
    return false;
  }
}

/**
 * Erase the prompt/KV cache for a llama-server slot. Soft-fails for remote
 * providers, non-llama stacks, and unsupported endpoints.
 */
export async function eraseLlamaCppKvSlot(
  baseUrl: string,
  options: LlamaKvSlotRequestOptions = {}
): Promise<{ ok: boolean; nErased?: number; error?: string }> {
  const result = await postLlamaSlotAction(
    baseUrl,
    "erase",
    {},
    {
      ...options,
      waitForIdle: options.waitForIdle !== false
    }
  );
  return {
    ok: result.ok,
    ...(result.nTokens !== undefined ? { nErased: result.nTokens } : {}),
    ...(result.error ? { error: result.error } : {})
  };
}

/** Persist the current slot KV under a session-scoped filename. */
export async function saveLlamaCppKvSlot(
  baseUrl: string,
  sessionId: string,
  options: LlamaKvSlotRequestOptions = {}
): Promise<LlamaKvSlotActionResult> {
  if (!sessionId.trim()) return { ok: false, action: "save", error: "empty sessionId" };
  return llamaSlotFile(baseUrl, "save", sessionSlotFilename(sessionId), {
    ...options,
    waitForIdle: options.waitForIdle !== false
  });
}

/** Load a previously saved session KV into the slot. */
export async function restoreLlamaCppKvSlot(
  baseUrl: string,
  sessionId: string,
  options: LlamaKvSlotRequestOptions = {}
): Promise<LlamaKvSlotActionResult> {
  if (!sessionId.trim()) return { ok: false, action: "restore", error: "empty sessionId" };
  return llamaSlotFile(baseUrl, "restore", sessionSlotFilename(sessionId), {
    ...options,
    waitForIdle: options.waitForIdle !== false
  });
}

export interface TransitionLlamaKvSlotArgs {
  fromSessionId?: string | null;
  toSessionId: string;
}

export interface TransitionLlamaKvSlotOptions extends LlamaKvSlotRequestOptions {
  env?: NodeJS.ProcessEnv;
  home?: string;
  existsSyncImpl?: ExistsSyncLike;
  /** Force erase-only even when persist is enabled. */
  persist?: boolean;
}

export interface TransitionLlamaKvSlotResult {
  ok: boolean;
  outcome: KvSlotTransitionOutcome;
  saved?: boolean;
  error?: string;
}

/**
 * Session-boundary transition: save leaving session → restore entering session
 * when a file exists, otherwise erase. Soft-fails; never throws.
 */
export async function transitionLlamaCppKvSlot(
  baseUrl: string,
  args: TransitionLlamaKvSlotArgs,
  options: TransitionLlamaKvSlotOptions = {}
): Promise<TransitionLlamaKvSlotResult> {
  const gated = gateLoopback(baseUrl);
  if (gated) {
    return {
      ok: false,
      outcome: "noop",
      ...(gated.error ? { error: gated.error } : {})
    };
  }

  const env = options.env ?? process.env;
  const persist = options.persist ?? isKvSlotPersistEnabled(env);
  const fetchImpl = resolveFetch(options);
  if (!fetchImpl) return { ok: false, outcome: "noop", error: "fetch unavailable" };

  const shared: LlamaKvSlotRequestOptions = {
    ...(options.slotId !== undefined ? { slotId: options.slotId } : {}),
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    ...(options.apiKey !== undefined ? { apiKey: options.apiKey } : {}),
    fetchImpl,
    waitForIdle: false
  };

  if (options.waitForIdle !== false) {
    await waitForLlamaSlotsIdle(baseUrl, fetchImpl, IDLE_WAIT_MS, options.apiKey);
  }

  let saved = false;
  let persistUnavailable = false;
  const fromId = args.fromSessionId?.trim() || null;
  if (persist && fromId) {
    const saveResult = await saveLlamaCppKvSlot(baseUrl, fromId, shared);
    saved = saveResult.ok;
    if (!saveResult.ok) {
      // Continue — restore/erase still clears the wrong session from the slot.
      logKvSlotFailure(`save ${fromId.slice(0, 8)}`, saveResult.error);
      persistUnavailable = isSlotPersistUnavailable(saveResult.error);
    }
  }

  const toId = args.toSessionId.trim();
  if (!toId) {
    const erased = await eraseLlamaCppKvSlot(baseUrl, { ...shared, waitForIdle: false });
    return {
      ok: erased.ok,
      outcome: erased.ok ? "erased" : "noop",
      saved,
      ...(erased.error ? { error: erased.error } : {})
    };
  }

  if (
    persist &&
    !persistUnavailable &&
    hasLlamaSlotSaveFile(toId, {
      env,
      ...(options.home !== undefined ? { home: options.home } : {}),
      ...(options.existsSyncImpl ? { existsSyncImpl: options.existsSyncImpl } : {})
    })
  ) {
    const restored = await restoreLlamaCppKvSlot(baseUrl, toId, shared);
    if (restored.ok) {
      return { ok: true, outcome: "restored", saved };
    }
    // Fall through to erase — corrupt/incompatible file must not poison the slot.
    logKvSlotFailure(`restore ${toId.slice(0, 8)}`, restored.error);
  }

  const erased = await eraseLlamaCppKvSlot(baseUrl, { ...shared, waitForIdle: false });
  return {
    ok: erased.ok,
    outcome: erased.ok ? "erased" : "noop",
    saved,
    ...(erased.error ? { error: erased.error } : {})
  };
}
