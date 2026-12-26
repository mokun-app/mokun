/**
 * Strictness adapts to the model: the reliability tier and the adaptivity knobs
 * derived from it.
 */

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
