/**
 * Metadata calls to a serving stack (`/props`, `/api/v1/models`, `/models`):
 * one fetch helper that carries the endpoint's auth headers, answers with the
 * JSON body or nothing, and takes its deadline from the learned latency of the
 * server. Kept free of imports from the rest of `models/` so every reader of
 * server metadata can use it.
 */

import { failOpenBounds, withLearnedRequest } from "../utils/deadline.js";
import { opClass } from "../utils/learned-deadline.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/**
 * Below this a "context window" is a parse artifact, not a real limit.
 * @provenance design
 */
export const MIN_CREDIBLE_CONTEXT_TOKENS = 1_024;

/** A token count a server reported (number or numeric string), floored; undefined when not credible. */
export function credibleTokens(value: unknown): number | undefined {
  const parsed = typeof value === "string" && value.trim() ? Number(value) : value;
  return typeof parsed === "number" &&
    Number.isFinite(parsed) &&
    parsed >= MIN_CREDIBLE_CONTEXT_TOKENS
    ? Math.floor(parsed)
    : undefined;
}

export type FetchLike = (
  url: string,
  init?: {
    signal?: AbortSignal;
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  }
) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

/** Auth headers for metadata probes on the endpoint the gateway serves. */
export type ProbeHeaders = Record<string, string>;

/**
 * Prior and floor of the learned `probe:context-window` deadline (a local server's metadata call).
 * @provenance prior
 */
const PROBE_PRIOR_MS = 4_000;

export interface ProbeRequest {
  fetchImpl: FetchLike;
  /** The caller's own timeout; absent, the deadline is learned. */
  timeoutMs: number | undefined;
  /**
   * End of the whole probe (epoch ms). A hung server stalls every candidate in
   * turn — up to seven for a local stack — so the candidates share one budget
   * instead of each spending a full learned deadline.
   */
  deadlineAt: number;
  headers: ProbeHeaders | undefined;
}

const PROBE_BUDGET_TIMEOUTS = 2;

/** The caller's fetch, else the global one. */
export function resolveFetch(fetchImpl: FetchLike | undefined): FetchLike | undefined {
  return fetchImpl ?? (globalThis as { fetch?: FetchLike }).fetch;
}

/** A metadata probe whose calls share one budget, carry the endpoint's auth headers and use the learned deadline. */
export function createProbe(
  fetchImpl: FetchLike,
  options?: { timeoutMs?: number; headers?: ProbeHeaders }
): ProbeRequest {
  return {
    fetchImpl,
    timeoutMs: options?.timeoutMs,
    deadlineAt: Date.now() + (options?.timeoutMs ?? PROBE_PRIOR_MS) * PROBE_BUDGET_TIMEOUTS,
    headers: options?.headers
  };
}

/** The JSON body of one metadata call; undefined on any failure, a non-2xx answer or an exhausted budget. */
export async function probeJson(
  probe: ProbeRequest,
  url: string,
  init?: { method?: string; body?: string }
): Promise<unknown> {
  const remainingMs = probe.deadlineAt - Date.now();
  if (remainingMs <= 0) return undefined;
  try {
    return await withLearnedRequest(
      opClass("probe", "serving-metadata"),
      failOpenBounds(PROBE_PRIOR_MS),
      async (deadlineMs) => {
        const controller = new AbortController();
        const timer = setTimeout(
          () => controller.abort(new DOMException("The operation timed out.", "TimeoutError")),
          Math.min(deadlineMs, remainingMs)
        );
        timer.unref?.();
        try {
          const response = await probe.fetchImpl(url, {
            ...init,
            ...(probe.headers ? { headers: probe.headers } : {}),
            signal: controller.signal
          });
          if (!response.ok) return undefined;
          return await response.json();
        } finally {
          clearTimeout(timer);
        }
      },
      probe.timeoutMs
    );
  } catch (error) {
    noteSuppressedError("serving-metadata-probe.probeJson", error, "probe");
    return undefined;
  }
}

/** LM Studio's native catalogs in preference order: v1 carries capabilities and loaded-instance config the v0 shape may omit. */
export async function* lmStudioNativeCatalogs(
  probe: ProbeRequest,
  serverRoot: string
): AsyncGenerator<unknown> {
  for (const path of ["/api/v1/models", "/api/v0/models"]) {
    const body = await probeJson(probe, `${serverRoot}${path}`);
    if (body !== undefined) yield body;
  }
}
