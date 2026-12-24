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

import { delayMs } from "./abort-delay.js";
import { isLoopbackProviderUrl, providerServerRoot } from "../models/provider-url-utils.js";
import { failOpenBounds, withLearnedRequest } from "../utils/deadline.js";
import { opClass } from "../utils/learned-deadline.js";
import { unknownErrorMessage, noteSuppressedError } from "../utils/unknown-error.js";

export interface LlamaSlotState {
  id: number;
  is_processing?: boolean;
}

export type LlamaSlotAction = "save" | "restore" | "erase";

export type KvSlotTransitionOutcome = "restored" | "erased" | "noop";

type FetchLike = (
  url: string,
  init?: RequestInit
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

type ExistsSyncLike = (path: string) => boolean;

const DEFAULT_SLOT_ID = 0;
/**
 * Prior and floor of the learned `kv-slot:erase` deadline; also the cap of one idle poll.
 * @provenance prior
 */
const DEFAULT_TIMEOUT_MS = 3_000;
const IDLE_POLL_MS = 50;
const IDLE_WAIT_MS = 8_000;
/**
 * Save/restore can write gigabytes — allow longer than erase. A safety cap on a transfer sized by the KV state, not a latency, so it is not learned.
 * @provenance cap
 */
const PERSIST_TIMEOUT_MS = 120_000;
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

/** Marks a transport failure (no connection, abort, deadline) the server never answered. */
const UNAVAILABLE_PREFIX = "unavailable";

const TRANSPORT_ERROR_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ENOTFOUND",
  "ETIMEDOUT",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET"
]);

function isTransportFailure(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === "AbortError" || error.name === "TimeoutError") return true;
  const code = (error as { code?: unknown }).code ?? (error.cause as { code?: unknown })?.code;
  if (typeof code === "string" && TRANSPORT_ERROR_CODES.has(code)) return true;
  return error instanceof TypeError && error.cause !== undefined;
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

function slotErrorMessageFromBody(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const row = body as { error?: unknown; message?: unknown };
  if (typeof row.message === "string") return row.message;
  if (typeof row.error === "string") return row.error;
  if (row.error && typeof row.error === "object") {
    const nested = (row.error as { message?: unknown }).message;
    if (typeof nested === "string") return nested;
  }
  return "";
}

function classifySlotHttpError(status: number, body: unknown): string {
  if (status === 401 || status === 403) return `unauthorized (${status})`;
  if (status === 404 || status === 501) return `unsupported (${status})`;
  const message = slotErrorMessageFromBody(body);
  // llama.cpp states "not supported" / multimodal only as prose; there is no code field.
  if (/not supported|multimodal/i.test(message)) return `unsupported (${status})`;
  return `HTTP ${status}`;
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

export function buildLlamaSlotActionUrl(
  baseUrl: string,
  action: LlamaSlotAction,
  slotId = DEFAULT_SLOT_ID
): string {
  return `${providerServerRoot(baseUrl)}/slots/${slotId}?action=${action}`;
}

export function parseLlamaSlotStates(body: unknown): LlamaSlotState[] {
  if (!Array.isArray(body)) return [];
  const slots: LlamaSlotState[] = [];
  for (const entry of body) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as { id?: unknown; is_processing?: unknown };
    const id = typeof row.id === "number" ? row.id : Number(row.id);
    if (!Number.isInteger(id) || id < 0) continue;
    slots.push({
      id,
      ...(typeof row.is_processing === "boolean" ? { is_processing: row.is_processing } : {})
    });
  }
  return slots;
}

async function fetchLlamaSlots(
  baseUrl: string,
  fetchImpl: FetchLike,
  timeoutMs: number,
  apiKey?: string
): Promise<LlamaSlotState[] | undefined> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();
  try {
    const response = await fetchImpl(`${providerServerRoot(baseUrl)}/slots`, {
      method: "GET",
      ...(apiKey
        ? {
            headers: {
              Authorization: /^Bearer\s/i.test(apiKey) ? apiKey : `Bearer ${apiKey}`
            }
          }
        : {}),
      signal: controller.signal
    });
    if (!response.ok) return undefined;
    return parseLlamaSlotStates(await response.json());
  } catch (error) {
    noteSuppressedError("kv-slot-flush.fetchLlamaSlots", error, "probe");
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

async function waitForLlamaSlotsIdle(
  baseUrl: string,
  fetchImpl: FetchLike,
  timeoutMs = IDLE_WAIT_MS,
  apiKey?: string
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const slots = await fetchLlamaSlots(
      baseUrl,
      fetchImpl,
      Math.min(DEFAULT_TIMEOUT_MS, timeoutMs),
      apiKey
    );
    if (!slots || !slots.some((slot) => slot.is_processing === true)) return;
    await delayMs(IDLE_POLL_MS);
  }
}

export interface LlamaKvSlotRequestOptions {
  slotId?: number;
  timeoutMs?: number;
  /** Bearer credential used by authenticated local llama-server proxies. */
  apiKey?: string;
  /** Wait for in-flight generation to finish (session switch after cancel). */
  waitForIdle?: boolean;
  fetchImpl?: FetchLike;
}

export interface LlamaKvSlotActionResult {
  ok: boolean;
  action: LlamaSlotAction;
  nTokens?: number;
  error?: string;
}

function resolveFetch(options: LlamaKvSlotRequestOptions): FetchLike | undefined {
  return options.fetchImpl ?? (globalThis as { fetch?: FetchLike }).fetch;
}

function gateLoopback(baseUrl: string): LlamaKvSlotActionResult | null {
  if (!baseUrl?.trim()) return { ok: false, action: "erase", error: "empty baseUrl" };
  if (!isLoopbackProviderUrl(baseUrl)) return { ok: false, action: "erase", error: "not loopback" };
  return null;
}

async function postLlamaSlotAction(
  baseUrl: string,
  action: LlamaSlotAction,
  body: Record<string, unknown>,
  options: LlamaKvSlotRequestOptions = {}
): Promise<LlamaKvSlotActionResult> {
  const gated = gateLoopback(baseUrl);
  if (gated) return { ...gated, action };

  const fetchImpl = resolveFetch(options);
  if (!fetchImpl) return { ok: false, action, error: "fetch unavailable" };

  const slotId = options.slotId ?? DEFAULT_SLOT_ID;
  const apiKey = options.apiKey?.trim() || process.env.MOKUN_API_KEY?.trim();

  if (options.waitForIdle) {
    await waitForLlamaSlotsIdle(baseUrl, fetchImpl, IDLE_WAIT_MS, apiKey);
  }

  const send = async (timeoutMs: number): Promise<LlamaKvSlotActionResult> => {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (apiKey) headers.Authorization = /^Bearer\s/i.test(apiKey) ? apiKey : `Bearer ${apiKey}`;
    const response = await fetchImpl(buildLlamaSlotActionUrl(baseUrl, action, slotId), {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!response.ok) {
      let errorBody: unknown;
      try {
        errorBody = await response.json();
      } catch {
        errorBody = undefined;
      }
      return { ok: false, action, error: classifySlotHttpError(response.status, errorBody) };
    }
    // n_written / n_read (SCKP appendix bytes) are informational — a 200 is success.
    const payload = (await response.json()) as {
      n_erased?: unknown;
      n_saved?: unknown;
      n_restored?: unknown;
    };
    const tokenField =
      action === "erase"
        ? payload.n_erased
        : action === "save"
          ? payload.n_saved
          : payload.n_restored;
    const nTokens =
      typeof tokenField === "number" && Number.isFinite(tokenField)
        ? Math.floor(tokenField)
        : undefined;
    return { ok: true, action, ...(nTokens !== undefined ? { nTokens } : {}) };
  };

  try {
    if (action !== "erase") return await send(options.timeoutMs ?? PERSIST_TIMEOUT_MS);
    return await withLearnedRequest(
      opClass("kv-slot", "erase"),
      failOpenBounds(DEFAULT_TIMEOUT_MS),
      send,
      options.timeoutMs
    );
  } catch (error) {
    const message = unknownErrorMessage(error);
    return {
      ok: false,
      action,
      error: isTransportFailure(error) ? `${UNAVAILABLE_PREFIX}: ${message}` : message
    };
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

/** Save the slot to, or load it from, this file in the server's `--slot-save-path`. */
export function llamaSlotFile(
  baseUrl: string,
  action: "save" | "restore",
  filename: string,
  options: LlamaKvSlotRequestOptions = {}
): Promise<LlamaKvSlotActionResult> {
  return postLlamaSlotAction(baseUrl, action, { filename }, options);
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
