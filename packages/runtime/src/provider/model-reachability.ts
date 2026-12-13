/**
 * Whether the endpoint a model is served from answers at all — what an
 * unattended agent start checks before it spends a turn. Any HTTP response
 * counts (a 401 or 404 still means the server is up); only no endpoint, a
 * refused connection or a missed deadline do not. No request body, no key and
 * no model call: nothing is billed and a busy one-slot server is not queued.
 */

import { opClass } from "../utils/learned-deadline.js";
import { failOpenBounds, withLearnedRequest } from "../utils/deadline.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export type ModelReachability = { ok: true } | { ok: false; code: ModelProblemCode };

export type ModelProblemCode = "model_no_endpoint" | "model_unreachable";

/**
 * Prior and floor of the learned `probe:model-reachable` deadline (one TCP + TLS round trip to a provider).
 * @provenance prior
 */
const PROBE_PRIOR_MS = 4_000;

export async function checkModelReachable(
  input: { baseUrl: string },
  fetchImpl: typeof fetch = fetch
): Promise<ModelReachability> {
  const baseUrl = input.baseUrl.trim();
  if (!baseUrl) return { ok: false, code: "model_no_endpoint" };
  try {
    await withLearnedRequest(
      opClass("probe", "model-reachable"),
      failOpenBounds(PROBE_PRIOR_MS),
      async (deadlineMs) => {
        const response = await fetchImpl(baseUrl, {
          method: "HEAD",
          redirect: "manual",
          signal: AbortSignal.timeout(deadlineMs)
        });
        await response.body?.cancel();
      }
    );
    return { ok: true };
  } catch (error) {
    noteSuppressedError("model-reachability.fetch", error, "probe");
    return { ok: false, code: "model_unreachable" };
  }
}
