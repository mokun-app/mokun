import { delayMs } from "../utils/abort-delay.js";
import { isLoopbackProviderUrl, providerServerRoot } from "../models/provider-url-utils.js";
import { failOpenBounds, withLearnedRequest } from "../utils/deadline.js";
import { opClass } from "../utils/learned-deadline.js";
import { unknownErrorMessage, noteSuppressedError } from "../utils/unknown-error.js";

export interface LlamaSlotState {
  id: number;
  is_processing?: boolean;
}

export type LlamaSlotAction = "save" | "restore" | "erase";

type FetchLike = (
  url: string,
  init?: RequestInit
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

const DEFAULT_SLOT_ID = 0;

/**
 * Prior and floor of the learned `kv-slot:erase` deadline; also the cap of one idle poll.
 * @provenance prior
 */
const DEFAULT_TIMEOUT_MS = 3_000;

const IDLE_POLL_MS = 50;

export const IDLE_WAIT_MS = 8_000;

/**
 * Save/restore can write gigabytes — allow longer than erase. A safety cap on a transfer sized by the KV state, not a latency, so it is not learned.
 * @provenance cap
 */
export const PERSIST_TIMEOUT_MS = 120_000;

/** Marks a transport failure (no connection, abort, deadline) the server never answered. */
export const UNAVAILABLE_PREFIX = "unavailable";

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
  if (status === 503 || /\bbusy\b|is processing|slot.*in use/i.test(message)) {
    return `busy (${status})`;
  }
  return `HTTP ${status}`;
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
    noteSuppressedError("llama-slot-client.fetchLlamaSlots", error, "probe");
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

export async function waitForLlamaSlotsIdle(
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

export function resolveFetch(options: LlamaKvSlotRequestOptions): FetchLike | undefined {
  return options.fetchImpl ?? (globalThis as { fetch?: FetchLike }).fetch;
}

export function gateLoopback(baseUrl: string): LlamaKvSlotActionResult | null {
  if (!baseUrl?.trim()) return { ok: false, action: "erase", error: "empty baseUrl" };
  if (!isLoopbackProviderUrl(baseUrl)) return { ok: false, action: "erase", error: "not loopback" };
  return null;
}

export async function postLlamaSlotAction(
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

/** Save the slot to, or load it from, this file in the server's `--slot-save-path`. */
export function llamaSlotFile(
  baseUrl: string,
  action: "save" | "restore",
  filename: string,
  options: LlamaKvSlotRequestOptions = {}
): Promise<LlamaKvSlotActionResult> {
  return postLlamaSlotAction(baseUrl, action, { filename }, options);
}
