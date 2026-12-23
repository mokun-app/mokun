import { DEFAULT_MAX_CONTEXT_TOKENS } from "@mokun/core";
import { uniformSampling, type ModelSamplingTable } from "./sampling-policy.js";
import { buildModelRuntimeProfiles } from "./model-runtime-catalog.js";
import { cachedHuggingFaceModel, type HuggingFaceModelCard } from "./huggingface-model-identity.js";
import { declaredModelOverride, modelIdentityRefTarget } from "./model-identity.js";
import { cachedModelsDevModel } from "./models-dev-catalog.js";
import { listedModel, type ListedModel } from "./models-dev-model-list.js";
import {
  applyDeclaredOverride,
  applyModelsDevEvidence,
  applyServedEvidence,
  recommendedPromptTokensForWindow
} from "./model-profile-evidence.js";
import type { ProviderSystemPlacement } from "../provider/openai-provider-types.js";
import type { ServingCapabilityIdentity } from "../provider/request-context-identity.js";
import type { ServingClass } from "../agent/task-harness-types.js";
import { getServingModelDescriptor, servingModelIdentityHints } from "./serving-model-registry.js";

export type ReasoningRequestMode = "omit" | "disable";

/**
 * How forgiving the airlock's input normalization is for this model.
 * Weaker models emit more malformed JSON, so they get more lossy-but-reported
 * coercion; frontier models get strict validation errors they can act on.
 */
export type NormalizationAggressiveness = "aggressive" | "standard" | "strict";
/** How much inline steering/guidance the policy plane emits. */
export type SteeringVerbosity = "verbose" | "minimal";
/** How eagerly the harness verifies outcomes rather than trusting them. */
export type VerificationEagerness = "eager" | "standard";
/** Whether tool results are rendered compactly to the model to save tokens. */
export type ResultRendering = "compact" | "full";
/**
 * Whether every tool schema carries a leading `i` intent field.
 * Under grammar-constrained decoding the schema's property order is the
 * generation order, so a first-position `i` forces a one-line plan *before*
 * the arguments are chosen. Worth the tokens on fragile models, noise on
 * capable ones that already plan in their thinking channel.
 */
export type IntentTracing = "on" | "off";
/**
 * How aggressively the answer-channel airlock treats harness-steering echo.
 * - "standard": presentation strip only (fragile locals — they rarely parrot).
 * - "strict": mostly-echo final answers are discarded/retried (capable/hosted).
 */
export type AnswerChannelDiscipline = "strict" | "standard";
/**
 * Adaptivity knobs ("strictness adapts to the model, in one place").
 * Derived once from a model's reliability tier so every plane reads the same
 * source instead of re-deriving "is this a small model?".
 */
export interface ModelAdaptivity {
  normalization: NormalizationAggressiveness;
  steering: SteeringVerbosity;
  verification: VerificationEagerness;
  resultRendering: ResultRendering;
  intentTracing: IntentTracing;
  answerChannelDiscipline: AnswerChannelDiscipline;
}

/** Reliability tier that drives {@link ModelAdaptivity}. */
export type ModelReliabilityTier = "fragile" | "capable" | "unknown";

export interface ModelRuntimeProfile extends ModelAdaptivity {
  idPattern: RegExp;
  label: string;
  maxContextTokens: number;
  /**
   * The provider's own cap on the prompt (models.dev `limit.input`) when it is
   * below the window: window = input + output there, so a prompt sized from the
   * window alone is rejected.
   */
  maxInputTokens?: number;
  recommendedMaxPromptTokens: number;
  toolLoopMaxTokens: number;
  finalMaxTokens: number;
  /** Completion ceiling a catalog (models.dev) or the user's override states; no turn asks more. */
  outputTokenLimit?: number;
  supportsTools: boolean;
  supportsVision: boolean;
  supportsStructuredOutput: boolean;
  reasoningMode: "thinking" | "non-thinking" | "unknown";
  /** Chat-template role contract resolved from model/template evidence. */
  systemPlacement?: ProviderSystemPlacement;
  /**
   * When true, tool calls use stream=false on loopback providers to work around a
   * known LM Studio / llama.cpp bug (#1066). Remote LAN/VPN providers always use
   * streaming so idle TCP sessions are not dropped by NAT while large tool
   * payloads generate.
   */
  nonStreamingTools: boolean;
  /**
   * Some local serving stacks accept OpenAI-style reasoning controls, while
   * some model templates ignore or reject them. "omit" keeps the payload clean.
   */
  disableReasoningRequestMode: ReasoningRequestMode;
  /**
   * Keep small models permanently in tool-calling mode. Small (≤14B) models
   * are unreliable at choosing between a text response and a tool call —
   * community benchmarks show free text/tool choice can drop multi-step
   * workflow completion from ~100% to single digits on 8B models. When true,
   * the orchestrator registers a synthetic `final_answer` tool, sends
   * `tool_choice: "required"`, and converts `final_answer` calls back into a
   * normal final text response.
   */
  forcedToolMode: boolean;
  /**
   * Preferred file-edit strategy for this model.
   * - "replace": search/replace + symbol tools as the happy path (Aider/Claude Code shape).
   *   Hash-anchored edits stay available for recovery only.
   * - "whole":   steer (prompt and recovery text) to full-file create/append. Weak or
   *   heavily quantized models often cannot reproduce exact search blocks reliably.
   *   The precision edit tools stay on the wire and a call to them runs as written.
   * - "hashline": hash-anchored search/replace for behaviorally fragile models
   *   that still use precision tools (MoE locals). workspace_read defaults
   *   include_anchors; anchor prefixes strip before match in the replace cascade.
   */
  preferredEditFormat: "replace" | "whole" | "hashline";
  /**
   * Fragile native tool calling: escalate the MAIN orchestrator to the
   * grammar-constrained structured envelope after a SINGLE malformed native
   * tool call (instead of the default two strikes). Native tools stay the
   * default even for these profiles — modern local stacks enforce the real
   * per-tool argument schema server-side, which the envelope's unconstrained
   * `arguments` object cannot. Sub-agents (which have no reactive escalation
   * path) still start these profiles directly in envelope mode.
   */
  preferStructuredToolCalls: boolean;
  /**
   * Official per-mode sampling recommendations for this model family. When
   * present, the orchestrator resolves the right row per turn type (thinking
   * general / thinking precise / non-thinking) and sends it with the request.
   * Profiles without a table send no sampling params at all — the serving
   * stack stays in control, matching the old behavior for unknown models.
   */
  sampling?: ModelSamplingTable;
  /**
   * Serving-stack speculative-decoding recommendation for this family. The
   * runtime cannot reconfigure the server, so this is consumed by
   * `diagnostics/serving-advisor.ts`, which surfaces it to the user as an
   * actionable advisory alongside the other serving-stack findings.
   */
  speculativeDecoding?: {
    kind: "mtp" | "draft-model";
    hint: string;
  };
}

/**
 * The intent knob a request serves. With template thinking on, the model
 * plans in its thinking channel before it picks the tool, so the `i` field
 * would only repeat that plan. Template thinking is latched per run (it is
 * part of the request context identity), so the tool block stays byte-stable.
 */
export function resolveRequestIntentTracing(
  profile: Pick<ModelAdaptivity, "intentTracing">,
  templateThinking: boolean
): IntentTracing {
  return templateThinking ? "off" : profile.intentTracing;
}

/**
 * The single place that maps a reliability tier to the adaptivity knobs.
 * Fragile models (small or those that emit malformed native tool calls)
 * get forgiving input handling, more steering, eager verification, and compact
 * result rendering; capable models get strict handling and full rendering; a
 * genuinely unknown model stays in the forgiving-but-neutral middle.
 */
export function deriveModelAdaptivity(tier: ModelReliabilityTier): ModelAdaptivity {
  switch (tier) {
    case "fragile":
      return {
        normalization: "aggressive",
        steering: "verbose",
        verification: "eager",
        resultRendering: "compact",
        intentTracing: "on",
        // Fragile models fail "dumb" (malformed JSON / truncate) more than they
        // parrot steering — keep standard answer discipline.
        answerChannelDiscipline: "standard"
      };
    case "capable":
      return {
        normalization: "strict",
        steering: "minimal",
        verification: "standard",
        resultRendering: "full",
        intentTracing: "off",
        answerChannelDiscipline: "strict"
      };
    case "unknown":
      return {
        normalization: "standard",
        steering: "minimal",
        verification: "standard",
        resultRendering: "full",
        intentTracing: "off",
        // Size-less unknowns keep standard answer discipline until hosted-family
        // inference marks them capable — avoids surprising small local aliases.
        answerChannelDiscipline: "standard"
      };
  }
}

/**
 * Inverse of {@link deriveModelAdaptivity} for serving-class.
 * Prefer `preferStructuredToolCalls` when present — named MoE profiles overlay
 * capable size with fragile tool behavior.
 */
export function reliabilityTierFromProfile(
  profile: Pick<ModelAdaptivity, "normalization"> & { preferStructuredToolCalls?: boolean }
): ModelReliabilityTier {
  if (profile.preferStructuredToolCalls === true || profile.normalization === "aggressive") {
    return "fragile";
  }
  if (profile.normalization === "strict") return "capable";
  return "unknown";
}

export type ModelReliabilityTierOverride = "auto" | "fragile" | "capable";

/** Settings override for local serving class — catalog is default when `auto`. */
export function resolveEffectiveReliabilityTier(
  profile: Pick<ModelAdaptivity, "normalization"> & { preferStructuredToolCalls?: boolean },
  override?: ModelReliabilityTierOverride
): ModelReliabilityTier {
  if (override === "fragile" || override === "capable") return override;
  return reliabilityTierFromProfile(profile);
}

/**
 * theme-settings default — local-small. Hosted/capable must not clip restore at this.
 * @provenance design
 */
export const LOCAL_DEFAULT_MAX_CONTEXT_MESSAGES = 30;
/**
 * Message-count floor for hosted / local_capable. Compaction / aging is the
 * real ceiling; a 30-turn restore cap shreds a long hosted session.
 * @provenance design
 */
export const HOSTED_MIN_CONTEXT_MESSAGES = 512;

/**
 * Effective recent-user-turn cap. 30 stays the local-fragile default; hosted
 * and local_capable raise the floor so token budget — not a message count —
 * is what bounds history.
 */
export function resolveMaxContextMessages(configured: number, servingClass: ServingClass): number {
  const n =
    Number.isFinite(configured) && configured > 0
      ? Math.floor(configured)
      : LOCAL_DEFAULT_MAX_CONTEXT_MESSAGES;
  if (servingClass === "local_fragile") return n;
  return Math.max(n, HOSTED_MIN_CONTEXT_MESSAGES);
}

const DEFAULT_PROFILE: Omit<ModelRuntimeProfile, "idPattern" | "label"> = {
  ...deriveModelAdaptivity("unknown"),
  maxContextTokens: DEFAULT_MAX_CONTEXT_TOKENS,
  recommendedMaxPromptTokens: recommendedPromptTokensForWindow(DEFAULT_MAX_CONTEXT_TOKENS),
  toolLoopMaxTokens: 8_192,
  finalMaxTokens: 12_288,
  supportsTools: true,
  supportsVision: false,
  supportsStructuredOutput: true,
  reasoningMode: "unknown",
  systemPlacement: "leading_or_interleaved",
  // Default true: work around an LM Studio bug where stream=true + tools
  // causes the stream to die before the tool call JSON emits. Models confirmed
  // to handle streaming tool calls correctly can set this to false explicitly.
  nonStreamingTools: true,
  disableReasoningRequestMode: "omit",
  forcedToolMode: false,
  preferredEditFormat: "replace",
  preferStructuredToolCalls: false
};

const MODEL_PROFILES = buildModelRuntimeProfiles(DEFAULT_PROFILE);

/** Absolute/local weight paths (GGUF, llama.cpp `--model`) used as identity hints. */
function isLocalWeightPath(id: string): boolean {
  const trimmed = id.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/") || /^[A-Za-z]:[\\/]/.test(trimmed)) return true;
  const file = (trimmed.split(/[?#]/)[0] ?? trimmed).replace(/\\/g, "/");
  return /\.gguf$/i.test(file);
}

function catalogLookupCandidates(
  modelId: string | undefined,
  relatedIds?: ReadonlyArray<string | null | undefined>
): string[] {
  const out: string[] = [];
  const add = (raw: string | null | undefined) => {
    if (!raw) return;
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (!out.includes(trimmed)) out.push(trimmed);
    const slash = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
    if (slash >= 0 && slash < trimmed.length - 1) {
      const base = trimmed.slice(slash + 1).split("?")[0] ?? "";
      if (base && !out.includes(base)) out.push(base);
    }
  };
  add(modelId);
  for (const id of relatedIds ?? []) add(id);
  return out;
}

function matchCatalogProfile(modelId: string): ModelRuntimeProfile | undefined {
  return MODEL_PROFILES.find((profile) => profile.idPattern.test(modelId));
}

function adaptCatalogProfile(known: ModelRuntimeProfile): ModelRuntimeProfile {
  // A capable named model that emits malformed native tool calls (the
  // 3B-active MoE families) is behaviorally fragile — treat it as such for
  // the adaptivity knobs even though its total parameter count is large.
  const tier: ModelReliabilityTier = known.preferStructuredToolCalls ? "fragile" : "capable";
  return { ...known, ...deriveModelAdaptivity(tier) };
}

/** The names a served id stands for, strongest first; each may name a family row or a listed model. */
function identityIds(
  modelId: string,
  relatedIds: readonly string[] | undefined,
  hubCard: HuggingFaceModelCard | null | undefined
): string[] {
  // Only local weight paths count as related, so a hosted router override cannot steal the profile.
  const paths = (relatedIds ?? []).filter((id) => typeof id === "string" && isLocalWeightPath(id));
  const ref = modelIdentityRefTarget(modelId);
  return [ref, modelId, ...paths, hubCard?.id, ...(hubCard?.baseModels ?? [])].filter(
    (id): id is string => !!id?.trim()
  );
}

/** What is known about the model: its own listed record, else its Hub card over its relatives' record. */
function applyKnownFacts(
  profile: ModelRuntimeProfile,
  listed: ListedModel | undefined,
  hubCard: HuggingFaceModelCard | null | undefined
): ModelRuntimeProfile {
  const known = listed ? applyModelsDevEvidence(profile, listed.model) : profile;
  if (!hubCard || listed?.exact) return known;
  const { contextTokens, vision, sampling } = hubCard;
  return {
    ...known,
    ...(sampling && !profile.sampling ? { sampling: uniformSampling(sampling) } : {}),
    ...(vision === undefined ? {} : { supportsVision: vision }),
    ...(contextTokens === undefined
      ? {}
      : {
          maxContextTokens: contextTokens,
          recommendedMaxPromptTokens: recommendedPromptTokensForWindow(contextTokens)
        })
  };
}

/** Whether anything but the name itself describes this model (a list, a Hub card). */
export function isKnownModel(modelId: string, relatedIds?: readonly string[]): boolean {
  const hubCard = cachedHuggingFaceModel(modelId);
  return !!hubCard || listedModel(identityIds(modelId, relatedIds, hubCard)) !== undefined;
}

export function resolveModelRuntimeProfile(
  modelId: string,
  relatedIds?: readonly string[]
): ModelRuntimeProfile {
  const hubCard = cachedHuggingFaceModel(modelId);
  const ids = identityIds(modelId, relatedIds, hubCard);
  const listed = listedModel(ids);
  const row = catalogLookupCandidates(ids[0], [...ids.slice(1), hubCard?.modelType])
    .map(matchCatalogProfile)
    .find((profile) => profile !== undefined);
  const profile = row ? adaptCatalogProfile(row) : profileFromName(modelId);
  return applyKnownFacts(profile, listed, hubCard);
}

/** The profile of a model no family row covers, sized by what its name publishes. */
function profileFromName(modelId: string): ModelRuntimeProfile {
  const normalized = modelId.toLowerCase();
  // Unknown ids get the conservative window until a size/context token in the
  // name, the Hub or live `/props` discovery says otherwise: an absolute
  // default above typical local n_ctx overflowed real servers. A published
  // size token still picks edit format. Family names do not.
  const maxContextTokens = inferContextFromName(normalized) ?? DEFAULT_MAX_CONTEXT_TOKENS;
  const paramSizeB = inferParamSizeBillionsFromName(normalized);
  const isSmallModel = paramSizeB !== undefined && paramSizeB <= 14;
  // An `A<n>B` token means mixture-of-experts: behaviour follows the ACTIVE
  // size even when the total is large. Same judgement the named
  // branch makes for curated MoE profiles, applied to the ones nobody has
  // curated yet.
  const activeParamSizeB = inferActiveParamSizeBillionsFromName(normalized);
  const behavesSmall = isSmallModel || (activeParamSizeB !== undefined && activeParamSizeB <= 14);
  // Fragile when small; capable when a published size is large. A size-less
  // name stays unknown: being listed says nothing about reliability.
  const tier: ModelReliabilityTier = behavesSmall
    ? "fragile"
    : paramSizeB !== undefined
      ? "capable"
      : "unknown";

  return {
    ...DEFAULT_PROFILE,
    ...deriveModelAdaptivity(tier),
    idPattern: /.*/u,
    label: modelId,
    maxContextTokens,
    recommendedMaxPromptTokens: recommendedPromptTokensForWindow(maxContextTokens),
    toolLoopMaxTokens: 65_536,
    finalMaxTokens: 32_768,
    // Small models: whole-file edits; MoE with small active params: hashline.
    forcedToolMode: isSmallModel,
    preferredEditFormat: isSmallModel
      ? "whole"
      : activeParamSizeB !== undefined && activeParamSizeB <= 14
        ? "hashline"
        : "replace",
    // Small dense models stay in tool-calling mode. A size token is enough for
    // that; native-tool proof is a separate flag.
    preferStructuredToolCalls: false
  };
}

/**
 * The profile of one concrete provider endpoint. Evidence wins in this order:
 * the user's per-model declaration, what the endpoint reports for an exact
 * live model match, the provider's models.dev entry, and last what is known
 * about the model itself.
 */
export function resolveServingModelRuntimeProfile(
  modelId: string,
  identity: ServingCapabilityIdentity
): ModelRuntimeProfile {
  const descriptor = getServingModelDescriptor(identity.endpointUrl, modelId);
  const catalog = cachedModelsDevModel(modelId, identity.provider) ?? cachedModelsDevModel(modelId);
  let profile = resolveModelRuntimeProfile(modelId, servingModelIdentityHints(descriptor));
  if (catalog) {
    profile = applyModelsDevEvidence(profile, catalog);
  }
  if (descriptor?.identity.status === "exact-match") {
    profile = applyServedEvidence(profile, descriptor);
  }
  return applyDeclaredOverride(profile, declaredModelOverride(modelId, identity.provider));
}

/**
 * Infer a model's parameter count (in billions) from its name. MoE names like
 * "30b-a3b" contain multiple size tokens — the TOTAL parameter count (largest
 * match) is used, since capability tracks total parameters more closely than
 * active parameters. Returns undefined when no size token is present.
 */
/**
 * ACTIVE parameters from the `A<n>B` naming convention (`…-35B-A3B`).
 *
 * For a mixture-of-experts model the behaviour this file adapts to — malformed
 * native tool calls, failed search/replace anchors, needing forced tool mode —
 * tracks the ACTIVE size, not the total. `inferParamSizeBillionsFromName` takes
 * `Math.max` over every `<n>b` in the name, so `qwen3.6-35b-a3b` reads as 35B
 * and lands in the "capable" tier while behaving like a 3B model.
 *
 * The named-profile branch already encodes this: a curated MoE is put in the
 * `fragile` ADAPTIVITY tier ("behaviorally fragile … even though its total
 * parameter count is large") while keeping capable defaults for
 * `forcedToolMode` / `preferredEditFormat`. The unnamed branch never got that
 * rule, so an MoE released last week — the normal state — runs with
 * capable-tier normalization, steering and verification until someone adds a
 * profile for it.
 *
 * Deliberately used ONLY for the adaptivity tier. Total params keep deciding
 * forced tool mode and edit format, exactly as the curated MoE profiles do; the
 * existing test "uses TOTAL parameter count for MoE names like 30b-a3b" pins
 * that, and it is right to.
 */
function inferActiveParamSizeBillionsFromName(normalizedModelId: string): number | undefined {
  const match = normalizedModelId.match(/\ba(\d+(?:\.\d+)?)b\b/);
  if (!match) return undefined;
  const size = Number.parseFloat(match[1]!);
  return Number.isFinite(size) && size > 0 && size <= 2000 ? size : undefined;
}

function inferParamSizeBillionsFromName(normalizedModelId: string): number | undefined {
  // `8x7b` is eight experts of 7B: the total is the product, not the 7.
  const experts = [...normalizedModelId.matchAll(/(\d+)x(\d+(?:\.\d+)?)b\b/g)].map(
    (m) => Number.parseInt(m[1]!, 10) * Number.parseFloat(m[2]!)
  );
  const plain = normalizedModelId.replace(/\d+x\d+(?:\.\d+)?b\b/g, " ");
  const matches = [...plain.matchAll(/(\d+(?:\.\d+)?)\s*b\b/g)];
  const sizes = [...experts, ...matches.map((m) => Number.parseFloat(m[1]!))].filter(
    (n) => Number.isFinite(n) && n > 0 && n <= 2000
  );
  if (sizes.length === 0) return undefined;
  return Math.max(...sizes);
}

/** The thinking flag a run may use: the user's request, unless the serving profile says the model cannot think. */
export function shouldEnableThinkingForModel(
  profile: Pick<ModelRuntimeProfile, "reasoningMode">,
  requested: boolean
): boolean {
  return requested && profile.reasoningMode !== "non-thinking";
}

function inferContextFromName(normalizedModelId: string): number | undefined {
  const tokenMatch = normalizedModelId.match(/(\d+)\s*k\b/);
  if (tokenMatch?.[1]) {
    return Number(tokenMatch[1]) * 1024;
  }

  const longContextMatch = normalizedModelId.match(/(262144|256000)/);
  return longContextMatch?.[1] ? Number(longContextMatch[1]) : undefined;
}
