/**
 * Where a model is served and how many requests its server decodes at once —
 * what the agent editor needs to warn that a background run would compete with
 * the chat on a single-slot local server.
 */

import { isHostedServing } from "../agent/greenfield-task-detection.js";
import {
  LOCAL_ENGINE_PROVIDER_ID,
  LOCAL_ENGINE_SLOTS
} from "../local-engine/local-engine-settings.js";
import { opClass } from "../utils/learned-deadline.js";
import { failOpenBounds, withLearnedRequest } from "../utils/deadline.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { asRecord } from "../utils/unknown-record.js";
import { providerServerRoot } from "../models/provider-url-utils.js";
import type { ProviderGateway } from "../models/provider-types.js";

export type ServingLocality = "local" | "remote" | "unknown";

export interface ModelServingSlots {
  locality: ServingLocality;
  /** Parallel decode slots the server reports; null when it does not say. */
  slots: number | null;
}

/**
 * What the picker shows and the run start obeys, from one rule: a local
 * server that decodes one request at a time (or does not say how many) lets a
 * second request evict the first one's prompt cache. `warn`: tell the user;
 * `gated`: unattended runs wait their turn on that endpoint.
 */
export interface ServingLane {
  warn: boolean;
  gated: boolean;
}

export function servingLane(serving: ModelServingSlots): ServingLane {
  const single = serving.locality === "local" && (serving.slots === null || serving.slots === 1);
  return { warn: single, gated: single };
}

/**
 * Prior and floor of the learned `probe:serving-slots` deadline (one metadata call to a local server).
 * @provenance prior
 */
const PROBE_PRIOR_MS = 1_500;

type FetchFn = typeof fetch;

/** `total_slots` of a llama-server `/props` payload. */
export function parseLlamaCppTotalSlots(body: unknown): number | null {
  const total = asRecord(body)?.total_slots;
  return typeof total === "number" && Number.isInteger(total) && total > 0 ? total : null;
}

/**
 * Locality comes from the serving-class owner (`isHostedServing`: hosted
 * registry identity, then the endpoint URL), never from the model id. A
 * provider without a known endpoint is neither local nor remote.
 */
export function servingLocality(input: { provider: string; baseUrl: string }): ServingLocality {
  const hosted = isHostedServing({
    provider: input.provider,
    ...(input.baseUrl ? { providerUrl: input.baseUrl } : {})
  });
  if (hosted) return "remote";
  return input.baseUrl ? "local" : "unknown";
}

async function fetchTotalSlots(
  fetchImpl: FetchFn,
  baseUrl: string,
  apiKey: string
): Promise<number | null> {
  try {
    return await withLearnedRequest(
      opClass("probe", "serving-slots"),
      failOpenBounds(PROBE_PRIOR_MS),
      async (deadlineMs) => {
        const response = await fetchImpl(`${providerServerRoot(baseUrl)}/props`, {
          redirect: "manual",
          signal: AbortSignal.timeout(deadlineMs),
          headers: {
            accept: "application/json",
            ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {})
          }
        });
        return response.ok ? parseLlamaCppTotalSlots(await response.json()) : null;
      }
    );
  } catch (error) {
    noteSuppressedError("serving-slots.fetch", error, "probe");
    return null;
  }
}

/**
 * How long a reported slot count is reused: it changes only when the server
 * restarts with other settings, and a run start asks on every attempt.
 * @provenance design
 */
const SLOTS_CACHE_MS = 5 * 60_000;

const reported = new Map<string, { slots: number; until: number }>();

/** Forget cached counts (tests, and a settings change that moves an endpoint). */
export function clearServingSlotsCache(): void {
  reported.clear();
}

export async function resolveModelServingSlots(
  input: { provider: string; baseUrl: string; apiKey?: string },
  fetchImpl: FetchFn = fetch,
  now: number = Date.now()
): Promise<ModelServingSlots> {
  const locality = servingLocality(input);
  // Known before it runs, so a chat's tool descriptions are the same whether or not it does.
  if (input.provider === LOCAL_ENGINE_PROVIDER_ID) return { locality, slots: LOCAL_ENGINE_SLOTS };
  if (locality !== "local") return { locality, slots: null };
  const key = providerServerRoot(input.baseUrl);
  const known = reported.get(key);
  if (known && known.until > now) return { locality, slots: known.slots };
  const slots = await fetchTotalSlots(fetchImpl, input.baseUrl, input.apiKey ?? "");
  // An answer that says nothing is probed again next time: the server may just be starting.
  if (slots !== null) reported.set(key, { slots, until: now + SLOTS_CACHE_MS });
  return { locality, slots };
}

/** The lane key of an endpoint: two providers on one server share one lane. */
export function servingEndpointKey(baseUrl: string): string {
  return providerServerRoot(baseUrl);
}

/**
 * How many requests to send an endpoint at once: `requested`, lowered to what
 * the endpoint decodes in parallel. A local server with one slot (or none
 * reported) serves interleaved requests alternately and evicts each one's
 * prompt cache, so it gets one at a time (`servingLane`); hosted endpoints keep
 * `requested`.
 */
export function capToServingSlots(requested: number, serving: ModelServingSlots): number {
  if (servingLane(serving).gated) return 1;
  if (serving.locality === "local" && serving.slots !== null) {
    return Math.max(1, Math.min(requested, serving.slots));
  }
  return requested;
}

type EndpointGateway = Pick<
  ProviderGateway,
  "getEndpointUrl" | "getProviderIdentity" | "getProbeHeaders"
>;

/** Where `gateway` is served and its slot count; null when it has no endpoint URL. */
export async function resolveGatewayServing(
  gateway: EndpointGateway
): Promise<ModelServingSlots | null> {
  const baseUrl = gateway.getEndpointUrl?.() ?? "";
  if (!baseUrl) return null;
  return resolveModelServingSlots({
    provider: gateway.getProviderIdentity?.() ?? "",
    baseUrl,
    apiKey: (gateway.getProbeHeaders?.().authorization ?? "").replace(/^Bearer\s+/i, "")
  });
}

/** {@link capToServingSlots} for the endpoint behind `gateway` (no endpoint URL → `requested`). */
export async function endpointDecodeWidth(
  requested: number,
  gateway: EndpointGateway
): Promise<number> {
  const limit = Math.max(1, requested);
  const serving = await resolveGatewayServing(gateway);
  return serving ? capToServingSlots(limit, serving) : limit;
}

/**
 * Whether `runner` is served on the very endpoint of `host` and that
 * endpoint's server reports one slot: work handed to `runner` then queues
 * behind `host`'s own requests, one at a time. A server that does not answer,
 * or a different endpoint, is not serial.
 */
export async function sharesSerialLane(
  host: EndpointGateway,
  runner: EndpointGateway
): Promise<boolean> {
  const hostUrl = host.getEndpointUrl?.() ?? "";
  const runnerUrl = runner.getEndpointUrl?.() ?? "";
  if (!hostUrl || !runnerUrl || servingEndpointKey(hostUrl) !== servingEndpointKey(runnerUrl)) {
    return false;
  }
  const serving = await resolveGatewayServing(runner);
  // Only a reported single slot counts: an unanswered probe is gated for runs but proves nothing here.
  return serving?.locality === "local" && serving.slots === 1;
}
