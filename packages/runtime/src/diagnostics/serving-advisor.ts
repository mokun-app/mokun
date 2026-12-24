/**
 * Serving-stack advisor.
 *
 * Mokun measures what it takes to tell a user their local serving stack is
 * misconfigured — llama.cpp `timings.cache_n`/`prompt_n` for KV reuse, live
 * context-window discovery, the model profile's speculative-decoding
 * capability. A split KV cache runs at a fraction of the speed with no other
 * signal than a number in a status bar.
 *
 * This module turns those signals into typed, actionable advisories. It is a
 * pure function over a snapshot: no I/O, no globals, fully testable, and it
 * never names a specific project — only serving-stack facts that hold for any
 * workspace.
 *
 * Advisories describe what the *user* must change on the server. The runtime
 * cannot reconfigure a serving stack over the OpenAI API, so producing a
 * recommendation — not silently attempting a fix — is the honest contract.
 */

import type { ModelRuntimeProfile } from "../models/model-runtime-profile.js";
import type { DiscoveredContextWindow } from "../models/context-window-discovery.js";
import type { ServingModelDescriptor } from "../models/serving-model-discovery.js";
import type { ProviderSupport } from "../provider/wire-support-evidence.js";
import {
  phrase,
  renderBasePhrase,
  textPhrase
} from "../agent/presentation/display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../contracts/presentation-types.js";

export type ServingAdvisoryId =
  | "kv-cache-thrash"
  | "context-envelope-overcommit"
  | "context-window-overshoot"
  | "context-window-underuse"
  | "model-identity-conflict"
  | "speculative-decoding-available"
  | "provider-support-degraded";

export type ServingAdvisorySeverity = "info" | "warning";

export interface ServingAdvisory {
  id: ServingAdvisoryId;
  severity: ServingAdvisorySeverity;
  /** One-line statement of what is wrong or available. */
  title: string;
  /** What the user should change, naming concrete flags where they exist. */
  detail: string;
  /** Display-catalog phrases behind `title` / `detail` (data inside them stays as is). */
  titlePhrase: DisplayPhrase;
  detailPhrase: DisplayPhrase;
}

/** An advisory whose title and detail render from the display catalog. */
function advisory(
  id: ServingAdvisoryId,
  severity: ServingAdvisorySeverity,
  titlePhrase: DisplayPhrase,
  detailPhrase: DisplayPhrase
): ServingAdvisory {
  return {
    id,
    severity,
    title: renderBasePhrase(titlePhrase),
    detail: renderBasePhrase(detailPhrase),
    titlePhrase,
    detailPhrase
  };
}

/** The inline notice of an advisory ("title — detail") as a display phrase. */
export function servingAdvisoryNoticePhrase(item: ServingAdvisory): DisplayPhrase {
  return phrase("advisory.inline", { title: item.titlePhrase, detail: item.detailPhrase });
}

export interface ServingSnapshot {
  modelId: string;
  modelProfile: Pick<ModelRuntimeProfile, "label" | "speculativeDecoding">;
  /**
   * The prompt size the user fixed by hand. Absent in automatic mode: the served
   * window is the budget there, so no setting can disagree with it.
   */
  configuredPromptTokens?: number | undefined;
  /** What the serving stack reports, when discovery succeeded. */
  discovered?: DiscoveredContextWindow | undefined;
  /** Rolling KV cache reuse ratio in [0,1] from llama.cpp `timings`. */
  cacheHitRatio?: number | undefined;
  /** Requests observed for `cacheHitRatio` — guards against one-sample noise. */
  cacheSamples?: number | undefined;
  /**
   * `max_tokens` the loop would request on a tool turn. Together with the
   * prompt budget this is the FULL envelope the server must fit; checking only
   * the prompt half is how a request can overcommit by tens of thousands of
   * tokens while every individual check reports "fine".
   */
  completionMaxTokens?: number | undefined;
  /** Native server observation for the selected id, when discovery succeeded. */
  modelIdentity?:
    | Pick<ServingModelDescriptor, "requestedModelId" | "observedModelId" | "identity" | "source">
    | undefined;
  /** Learned wire evidence for this serving identity (`wire-support-evidence.ts`). */
  providerSupport?: ProviderSupport | undefined;
}

/**
 * Below this reuse ratio a multi-turn local session is re-prefilling history it
 * should have kept. The dominant real-world cause is more than one server slot:
 * llama.cpp splits the KV cache across `--parallel` slots and round-robins, so
 * consecutive turns of one conversation land in different slots and each one
 * re-prefills from scratch.
 */
const KV_REUSE_FLOOR = 0.3;
/** One or two requests say nothing; a conversation does. */
const MIN_CACHE_SAMPLES = 4;
/**
 * Only flag an unused window when the headroom is worth reclaiming. Below this
 * the advice is noise — a safety buffer legitimately leaves some room.
 */
const CONTEXT_UNDERUSE_RATIO = 0.6;

function kvCacheAdvisory(snapshot: ServingSnapshot): ServingAdvisory | undefined {
  const { cacheHitRatio, cacheSamples } = snapshot;
  if (cacheHitRatio === undefined || !Number.isFinite(cacheHitRatio)) return undefined;
  if ((cacheSamples ?? 0) < MIN_CACHE_SAMPLES) return undefined;
  if (cacheHitRatio >= KV_REUSE_FLOOR) return undefined;

  return advisory(
    "kv-cache-thrash",
    "warning",
    phrase("advisory.kv_title", { percent: Math.round(cacheHitRatio * 100) }),
    phrase("advisory.kv_detail")
  );
}

function contextWindowAdvisory(snapshot: ServingSnapshot): ServingAdvisory | undefined {
  const { discovered, configuredPromptTokens } = snapshot;
  if (!discovered || !configuredPromptTokens) return undefined;

  // The whole envelope first: prompt budget + the completion the loop will ask
  // for. A request sized `prompt + max_tokens` beyond the served window makes
  // the server either shift context or reject — both discard the KV cache, and
  // the symptom the user sees is "it re-prefills every turn". Checking only the
  // prompt half reports "fine" the entire time.
  const completion = snapshot.completionMaxTokens ?? 0;
  if (completion > 0 && configuredPromptTokens + completion > discovered.contextTokens) {
    const overcommit = configuredPromptTokens + completion - discovered.contextTokens;
    return advisory(
      "context-envelope-overcommit",
      "warning",
      phrase("advisory.envelope_title", {
        prompt: configuredPromptTokens,
        completion,
        window: discovered.contextTokens,
        over: overcommit
      }),
      phrase("advisory.envelope_detail")
    );
  }

  if (configuredPromptTokens > discovered.contextTokens) {
    return advisory(
      "context-window-overshoot",
      "warning",
      phrase("advisory.overshoot_title", {
        prompt: configuredPromptTokens,
        window: discovered.contextTokens
      }),
      phrase(
        discovered.source === "lmstudio-loaded"
          ? "advisory.overshoot_detail_lmstudio"
          : "advisory.overshoot_detail_server"
      )
    );
  }

  if (configuredPromptTokens < discovered.contextTokens * CONTEXT_UNDERUSE_RATIO) {
    return advisory(
      "context-window-underuse",
      "info",
      phrase("advisory.underuse_title", {
        prompt: configuredPromptTokens,
        window: discovered.contextTokens
      }),
      phrase("advisory.underuse_detail")
    );
  }

  return undefined;
}

function speculativeDecodingAdvisory(snapshot: ServingSnapshot): ServingAdvisory | undefined {
  const spec = snapshot.modelProfile.speculativeDecoding;
  if (!spec) return undefined;
  // An MTP model id means the user already set this up.
  if (spec.kind === "mtp" && /mtp/i.test(snapshot.modelId)) return undefined;

  return advisory(
    "speculative-decoding-available",
    "info",
    phrase("advisory.spec_title", { model: snapshot.modelProfile.label }),
    textPhrase(spec.hint)
  );
}

function modelIdentityAdvisory(snapshot: ServingSnapshot): ServingAdvisory | undefined {
  const observed = snapshot.modelIdentity;
  if (observed?.identity.status !== "active-candidate-conflict" || !observed.observedModelId) {
    return undefined;
  }
  return advisory(
    "model-identity-conflict",
    "warning",
    phrase("advisory.identity_title", { model: observed.requestedModelId }),
    phrase("advisory.identity_detail", {
      source: observed.source,
      observed: observed.observedModelId
    })
  );
}

/** The endpoint refuses fields or replayed state the model needs — say so, don't hide it. */
function providerSupportAdvisory(snapshot: ServingSnapshot): ServingAdvisory | undefined {
  const support = snapshot.providerSupport;
  if (support?.level !== "degraded") return undefined;
  return advisory(
    "provider-support-degraded",
    "warning",
    phrase("advisory.degraded_title", { model: snapshot.modelProfile.label }),
    phrase("advisory.degraded_detail", { reasons: support.reasons.join("; ") })
  );
}

/**
 * Evaluate a serving snapshot. Returns advisories most severe first; an empty
 * array means the stack looks correctly configured for this model.
 */
export function evaluateServingSnapshot(snapshot: ServingSnapshot): ServingAdvisory[] {
  const advisories = [
    modelIdentityAdvisory(snapshot),
    providerSupportAdvisory(snapshot),
    kvCacheAdvisory(snapshot),
    contextWindowAdvisory(snapshot),
    speculativeDecodingAdvisory(snapshot)
  ].filter((advisory): advisory is ServingAdvisory => advisory !== undefined);

  const severityRank: Record<ServingAdvisorySeverity, number> = { warning: 0, info: 1 };
  return advisories.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);
}

/**
 * Rolling KV-reuse average. A single turn's ratio is meaningless — the first
 * request of a conversation always reuses nothing — so the advisory needs the
 * trend, not the sample.
 */
export class KvCacheReuseTracker {
  private sum = 0;
  private count = 0;

  /** Feed one `timings`-derived ratio. Values outside [0,1] are ignored. */
  record(ratio: number): void {
    if (!Number.isFinite(ratio) || ratio < 0 || ratio > 1) return;
    this.sum += ratio;
    this.count += 1;
  }

  get samples(): number {
    return this.count;
  }

  get average(): number | undefined {
    return this.count === 0 ? undefined : this.sum / this.count;
  }

  reset(): void {
    this.sum = 0;
    this.count = 0;
  }
}

/**
 * Tracks which advisories were already reported so a long session surfaces each
 * one once instead of on every turn. Re-arming happens only when the advisory
 * clears and recurs, which is the signal worth seeing again.
 */
export class ServingAdvisoryReporter {
  private readonly reported = new Set<ServingAdvisoryId>();

  /** Advisories that are new since the last call. */
  next(snapshot: ServingSnapshot): ServingAdvisory[] {
    const current = evaluateServingSnapshot(snapshot);
    const currentIds = new Set(current.map((advisory) => advisory.id));
    for (const id of this.reported) {
      if (!currentIds.has(id)) this.reported.delete(id);
    }
    const fresh = current.filter((advisory) => !this.reported.has(advisory.id));
    for (const advisory of fresh) this.reported.add(advisory.id);
    return fresh;
  }

  reset(): void {
    this.reported.clear();
  }
}
