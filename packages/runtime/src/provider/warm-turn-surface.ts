import type { SamplingParams } from "../models/sampling-policy.js";
import type {
  ProviderMessage,
  ProviderToolDefinition,
  ReasoningEffortWire
} from "./openai-provider-types.js";

/**
 * Byte-identical surface of the live request: what a warm side call has to
 * reproduce to keep the prefix intact.
 */
export interface WarmTurnSurface {
  /** Model the live turn ran on — the only model whose KV state is warm. */
  modelId: string;
  /** Live prefix: system prompt, history, ephemeral run-control tail. */
  livePrefix: ProviderMessage[];
  /** Native history → the live view, for a caller that starts from native history (the compaction bridge). */
  renderLivePrefix?: ((messages: ProviderMessage[]) => ProviderMessage[]) | undefined;
  /** Raw history length when this request was sent: what follows it is the live answer. */
  historyLength?: number | undefined;
  /** Live tool block, re-served verbatim. Undefined when the live turn sent none. */
  tools?: ProviderToolDefinition[] | undefined;
  /** Session-frozen template kwargs flag for this run (2-07). */
  enableThinking: boolean;
  /** Session `reasoning_effort` (template input) — re-served so the side call renders the same head. */
  reasoningEffort?: ReasoningEffortWire | undefined;
  /** The live turn's sampling row; a thinking side call samples like the turn it extends. */
  sampling?: SamplingParams | undefined;
  /** The live turn's session cache key; a side call routes under its own key derived from it (`sideCallCacheKey`). */
  promptCacheKey?: string | undefined;
  /**
   * Whether the live turn's model, as served, takes image input — the value the
   * vision injection plane uses. Tools read it to decide if an image is attached
   * or stays a path; absent when no turn has resolved it.
   */
  imagesAccepted?: boolean | undefined;
}
