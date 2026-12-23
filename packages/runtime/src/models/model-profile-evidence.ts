import type { DeclaredModelOverride } from "./model-identity.js";
import type { ModelRuntimeProfile } from "./model-runtime-profile.js";
import type { ModelsDevModel } from "./models-dev-catalog.js";
import { uniformSampling } from "./sampling-policy.js";
import type { ServingModelDescriptor } from "./serving-model-discovery.js";

/**
 * Share of the context window a profile recommends for the prompt; the rest is left for the
 * completion and tool results. A design split, not a measurement.
 * @provenance design
 */
const RECOMMENDED_PROMPT_WINDOW_SHARE = 0.5;

/** The profile's recommended prompt budget for a context window of `windowTokens`. */
export function recommendedPromptTokensForWindow(windowTokens: number): number {
  return Math.floor(windowTokens * RECOMMENDED_PROMPT_WINDOW_SHARE);
}

/** The user's per-model limits win over every catalog (`model-identity.ts`). */
export function applyDeclaredOverride(
  profile: ModelRuntimeProfile,
  override: DeclaredModelOverride | undefined
): ModelRuntimeProfile {
  if (!override?.contextTokens && !override?.outputTokens) return profile;
  return {
    ...profile,
    ...(override.contextTokens
      ? {
          maxContextTokens: override.contextTokens,
          recommendedMaxPromptTokens: Math.min(
            recommendedPromptTokensForWindow(override.contextTokens),
            profile.maxInputTokens ?? Number.POSITIVE_INFINITY
          )
        }
      : {}),
    ...(override.outputTokens
      ? {
          toolLoopMaxTokens: Math.min(profile.toolLoopMaxTokens, override.outputTokens),
          finalMaxTokens: override.outputTokens,
          outputTokenLimit: override.outputTokens
        }
      : {})
  };
}

export function applyModelsDevEvidence(
  profile: ModelRuntimeProfile,
  catalog: ModelsDevModel
): ModelRuntimeProfile {
  const tools = catalog.capabilities.tool_call;
  const vision = catalog.capabilities.vision;
  const structured = catalog.capabilities.structured_output;
  const reasoning = catalog.capabilities.reasoning;
  const context = catalog.limits.context;
  const output = catalog.limits.output;
  const inputCap =
    catalog.limits.input !== undefined && (context === undefined || catalog.limits.input < context)
      ? catalog.limits.input
      : undefined;
  const sampling = profile.sampling ?? (catalog.sampling && uniformSampling(catalog.sampling));
  return {
    ...profile,
    ...(sampling ? { sampling } : {}),
    ...(typeof tools === "boolean" ? { supportsTools: tools } : {}),
    ...(typeof vision === "boolean" ? { supportsVision: vision } : {}),
    ...(typeof structured === "boolean" ? { supportsStructuredOutput: structured } : {}),
    ...(typeof reasoning === "boolean"
      ? {
          reasoningMode: reasoning
            ? profile.reasoningMode === "unknown"
              ? "thinking"
              : profile.reasoningMode
            : "non-thinking"
        }
      : {}),
    ...(context !== undefined
      ? {
          maxContextTokens: context,
          recommendedMaxPromptTokens: recommendedPromptTokensForWindow(context)
        }
      : {}),
    ...(inputCap !== undefined
      ? {
          maxInputTokens: inputCap,
          recommendedMaxPromptTokens: Math.min(
            context !== undefined
              ? recommendedPromptTokensForWindow(context)
              : profile.recommendedMaxPromptTokens,
            inputCap
          )
        }
      : {}),
    ...(output !== undefined
      ? {
          toolLoopMaxTokens: Math.min(profile.toolLoopMaxTokens, output),
          finalMaxTokens: Math.min(profile.finalMaxTokens, output),
          outputTokenLimit: output
        }
      : {})
  };
}

/**
 * What the endpoint itself reports for this exact model load (`/props`, the
 * native or `/v1/models` listing) beats every catalog: the window it loaded and
 * the capabilities its template and projector declare.
 */
export function applyServedEvidence(
  profile: ModelRuntimeProfile,
  served: ServingModelDescriptor
): ModelRuntimeProfile {
  const { vision, toolUse: tools, reasoning } = served.capabilities;
  const context =
    served.contextTokens.status === "reported" ? served.contextTokens.value : undefined;
  return {
    ...profile,
    ...(vision.status === "reported" ? { supportsVision: vision.value === true } : {}),
    ...(tools.status === "reported" ? { supportsTools: tools.value === true } : {}),
    ...(reasoning.status === "reported"
      ? {
          reasoningMode:
            reasoning.value === true
              ? profile.reasoningMode === "unknown"
                ? "thinking"
                : profile.reasoningMode
              : "non-thinking"
        }
      : {}),
    ...(context !== undefined
      ? {
          maxContextTokens: context,
          recommendedMaxPromptTokens: Math.min(
            recommendedPromptTokensForWindow(context),
            profile.maxInputTokens ?? Number.POSITIVE_INFINITY
          )
        }
      : {})
  };
}
