/**
 * Per-turn-type sampling policy.
 *
 * The serving stack cannot distinguish an edit/tool turn from a brainstorm
 * turn — only the harness knows the turn type — so model profiles that ship
 * official per-mode sampling recommendations get them resolved here and sent
 * with the request. Profiles without a table send nothing, leaving the serving
 * stack in control (the previous behavior for every model).
 *
 * Source rule: only vendor model-card / Unsloth deployment numbers verified
 * against Hugging Face READMEs. No invented precision splits when
 * the card publishes a single config. When a card is silent or auth-gated,
 * omit the table — a wrong override is worse than the server default.
 *
 * Repetition control note: presence_penalty in the Qwen non-thinking row is
 * the vendor's own anti-repetition knob (1.5). Applying it at sampling time
 * prevents the loops that stream-handler / loop-guards otherwise catch
 * reactively.
 */

export interface SamplingParams {
  temperature?: number;
  top_p?: number;
  /** llama.cpp / LM Studio / vLLM extension — stripped for remote providers. */
  top_k?: number;
  /** llama.cpp / LM Studio extension — stripped for remote providers. */
  min_p?: number;
  presence_penalty?: number;
}

export interface ModelSamplingTable {
  /** Thinking mode, general/conversational turns. */
  thinking?: SamplingParams;
  /**
   * Thinking mode, precision turns (tool loops, file edits, code-mode
   * finals). Falls back to `thinking` when absent.
   */
  thinkingPrecise?: SamplingParams;
  /** Non-thinking turns, and models whose reasoningMode is "non-thinking". */
  nonThinking?: SamplingParams;
  /** Accuracy-biased conversational facts and direct questions. */
  factual?: SamplingParams;
  /** Broad explanations and ideation where a wider answer space is useful. */
  creative?: SamplingParams;
  /**
   * The vendor's documented anti-repetition setting, used only for the turn
   * retried after a stream-repetition cut (`stream-turn-gates-recovery.ts`).
   * Retrying with the sampling that just spiralled reproduced the spiral —
   * 4 cuts in a row, then `blocked`. Request-body
   * fields only, so the KV prefix is untouched. Absent → the turn's own row.
   */
  repetitionRecovery?: SamplingParams;
}

export type SamplingTurnKind =
  "precise" | "general" | "factual" | "creative" | "repetition_recovery";

export function resolveSamplingParams(args: {
  table: ModelSamplingTable | undefined;
  thinkingEnabled: boolean;
  turnKind: SamplingTurnKind;
}): SamplingParams | undefined {
  const table = args.table;
  if (!table) return undefined;
  if (!args.thinkingEnabled) return table.nonThinking;
  if (args.turnKind === "repetition_recovery") {
    return table.repetitionRecovery ?? table.thinkingPrecise ?? table.thinking;
  }
  if (args.turnKind === "precise") return table.thinkingPrecise ?? table.thinking;
  if (args.turnKind === "factual") return table.factual ?? table.thinkingPrecise ?? table.thinking;
  if (args.turnKind === "creative") return table.creative ?? table.thinking;
  return table.thinking;
}

function uniform(params: SamplingParams): ModelSamplingTable {
  return { thinking: params, nonThinking: params };
}

/**
 * gpt-oss (OpenAI open-weight): harmony format trained at temperature 1.0 /
 * top_p 1.0 with no top_k truncation.
 */
export const GPT_OSS_SAMPLING: ModelSamplingTable = uniform({
  temperature: 1.0,
  top_p: 1.0
});

/**
 * Gemma 4 (google/gemma-4-*-it "Best Practices"): one standardized config
 * across all use cases — no invented precision variant.
 */
export const GEMMA_SAMPLING: ModelSamplingTable = uniform({
  temperature: 1.0,
  top_p: 0.95,
  top_k: 64
});

/**
 * Meta Muse Glimmer 30B (meta-models/Muse-Glimmer-30B Best Practices, HF
 * trending): temperature 1.0, top_p 0.95, top_k 64.
 */
export const MUSE_GLIMMER_SAMPLING: ModelSamplingTable = uniform({
  temperature: 1.0,
  top_p: 0.95,
  top_k: 64
});

/**
 * Qwen3 / Qwen3.6 / Qwen3.8-27B (Qwen + Unsloth cards):
 *  - thinking, general:        temp 1.0, top_p 0.95, top_k 20, min_p 0
 *  - thinking, precise coding: temp 0.6, top_p 0.95, top_k 20, min_p 0
 *    (Qwen3/3.6 publish the precision split; 3.8-27B publishes the same
 *    thinking/instruct pair — reuse precision for tool turns)
 *  - non-thinking / instruct:  temp 0.7, top_p 0.8,  top_k 20, presence 1.5
 *  - repetition recovery: the precise row plus presence 1.5 — the cards say
 *    to raise presence_penalty (0–2) "to reduce endless repetitions" and use
 *    1.5 in their own rows (Qwen3.6-35B-A3B card)
 *
 * Qwen3.8-2.4T-A95B (Max) is thinking-only and only publishes the thinking
 * row; the shared table still applies when thinking is on.
 */
export const QWEN3_SAMPLING: ModelSamplingTable = {
  thinking: { temperature: 1.0, top_p: 0.95, top_k: 20, min_p: 0 },
  thinkingPrecise: { temperature: 0.6, top_p: 0.95, top_k: 20, min_p: 0 },
  factual: { temperature: 0.6, top_p: 0.95, top_k: 20, min_p: 0 },
  creative: { temperature: 1.0, top_p: 0.95, top_k: 20, min_p: 0 },
  nonThinking: { temperature: 0.7, top_p: 0.8, top_k: 20, presence_penalty: 1.5 },
  repetitionRecovery: { temperature: 0.6, top_p: 0.95, top_k: 20, min_p: 0, presence_penalty: 1.5 }
};

/**
 * Qwen4-35B-A3B (Qwen card): one thinking row and one non-thinking row, no
 * precision split. Against endless repetition the card raises presence_penalty
 * (0–2); 1.5 is the value of its own non-thinking row.
 */
export const QWEN4_SAMPLING: ModelSamplingTable = {
  thinking: { temperature: 1.0, top_p: 0.95, top_k: 20, min_p: 0 },
  nonThinking: { temperature: 0.7, top_p: 0.8, top_k: 20, min_p: 0, presence_penalty: 1.5 },
  repetitionRecovery: { temperature: 1.0, top_p: 0.95, top_k: 20, min_p: 0, presence_penalty: 1.5 }
};

/**
 * DeepSeek-R1 (+ distillates): card recommends temperature 0.5–0.7 (0.6),
 * benchmarks use top_p 0.95. Single config — no invented precision split.
 */
export const DEEPSEEK_R1_SAMPLING: ModelSamplingTable = uniform({
  temperature: 0.6,
  top_p: 0.95
});

/**
 * DeepSeek-V3.2 local deployment recommendation: temperature 1.0, top_p 0.95.
 */
export const DEEPSEEK_V3_2_SAMPLING: ModelSamplingTable = uniform({
  temperature: 1.0,
  top_p: 0.95
});

/**
 * DeepSeek-V4-Pro-0813 / V4-Flash-0731 local deployment:
 * temperature 1.0; top_p 0.95 for agentic scenarios, 1.0 otherwise.
 */
export const DEEPSEEK_V4_SAMPLING: ModelSamplingTable = {
  thinking: { temperature: 1.0, top_p: 1.0 },
  thinkingPrecise: { temperature: 1.0, top_p: 0.95 },
  factual: { temperature: 1.0, top_p: 0.95 },
  creative: { temperature: 1.0, top_p: 1.0 },
  nonThinking: { temperature: 1.0, top_p: 1.0 }
};

/**
 * GLM-4.6 / 4.7 / 5.x (Z.ai cards + migration docs): default temperature 1.0,
 * top_p 0.95. GLM-4.6 also documents top_k 40; later cards omit it — send
 * top_k only when the family traditionally publishes it (4.6 path below).
 * Do not invent a low-temp precision row: Cerebras/Z.ai warn against
 * temperature < 0.8 while thinking is enabled.
 */
export const GLM_SAMPLING: ModelSamplingTable = uniform({
  temperature: 1.0,
  top_p: 0.95
});

/** GLM-4.6 explicitly documents top_k 40 alongside the 1.0 / 0.95 defaults. */
export const GLM_4_6_SAMPLING: ModelSamplingTable = uniform({
  temperature: 1.0,
  top_p: 0.95,
  top_k: 40
});

/**
 * MiniMax-M2: temperature 1.0, top_p 0.95, top_k 40 (MiniMax-M2 README).
 */
export const MINIMAX_M2_SAMPLING: ModelSamplingTable = uniform({
  temperature: 1.0,
  top_p: 0.95,
  top_k: 40
});

/**
 * MiniMax-M3: temperature 1.0, top_p 0.95 (M3 / M3-MXFP8 cards; no top_k).
 */
export const MINIMAX_M3_SAMPLING: ModelSamplingTable = uniform({
  temperature: 1.0,
  top_p: 0.95
});

/**
 * Kimi K2.5 / K2.6: thinking temp 1.0, instant/non-thinking 0.6, top_p 0.95
 * (Moonshot HF README note).
 */
export const KIMI_K2_SAMPLING: ModelSamplingTable = {
  thinking: { temperature: 1.0, top_p: 0.95 },
  nonThinking: { temperature: 0.6, top_p: 0.95 }
};

/**
 * Kimi-K2-Instruct (non-thinking coding instruct): recommended temperature 0.6.
 */
export const KIMI_K2_INSTRUCT_SAMPLING: ModelSamplingTable = uniform({
  temperature: 0.6
});

/**
 * Kimi K3: benchmarks use temperature 1.0; top_p 0.95 for single-step, 1.0
 * for agentic tasks (Kimi-K3 README). Harness agent turns → 1.0; factual
 * single-step chat → 0.95.
 */
export const KIMI_K3_SAMPLING: ModelSamplingTable = {
  thinking: { temperature: 1.0, top_p: 1.0 },
  thinkingPrecise: { temperature: 1.0, top_p: 1.0 },
  factual: { temperature: 1.0, top_p: 0.95 },
  creative: { temperature: 1.0, top_p: 1.0 },
  nonThinking: { temperature: 1.0, top_p: 1.0 }
};

/**
 * Devstral Small/Large 2 (mistralai Devstral HF examples + Unsloth):
 * temperature 0.15; Unsloth also documents min_p 0.01 for llama.cpp.
 */
export const DEVSTRAL_SAMPLING: ModelSamplingTable = uniform({
  temperature: 0.15,
  min_p: 0.01
});

/**
 * Magistral (mistralai/Magistral-Small-2509 Sampling parameters section):
 * temperature 0.7, top_p 0.95.
 */
export const MAGISTRAL_SAMPLING: ModelSamplingTable = uniform({
  temperature: 0.7,
  top_p: 0.95
});

/**
 * Llama 4 Scout / Maverick (Meta via Unsloth deployment guide — HF gated):
 * temperature 0.6, top_p 0.9, min_p 0.01.
 */
export const LLAMA4_SAMPLING: ModelSamplingTable = uniform({
  temperature: 0.6,
  top_p: 0.9,
  min_p: 0.01
});

/**
 * inclusionAI Ling-3.0 (Ling-3.0-tiny card, HF trending):
 * temperature 1.0, top_p 0.95, top_k 20.
 */
export const LING3_SAMPLING: ModelSamplingTable = uniform({
  temperature: 1.0,
  top_p: 0.95,
  top_k: 20
});

/**
 * NVIDIA Nemotron 3.5 Lightning (NVIDIA-Nemotron-3.5-Lightning card):
 * temperature 1.0, top_p 0.95.
 */
export const NEMOTRON_SAMPLING: ModelSamplingTable = uniform({
  temperature: 1.0,
  top_p: 0.95
});

/** Xiaomi MiMo V2.6 (MiMo-V2.6-Flash card): temperature 1.0, top_p 0.95. */
export const MIMO_SAMPLING: ModelSamplingTable = uniform({ temperature: 1.0, top_p: 0.95 });

/** Tencent Hy3 / Hy4 (model cards): temperature 0.9, top_p 1.0. */
export const HY_SAMPLING: ModelSamplingTable = uniform({ temperature: 0.9, top_p: 1.0 });

/** IBM Granite 4.x (granite-4.2 card): temperature 1.0, top_p 0.95. */
export const GRANITE_SAMPLING: ModelSamplingTable = uniform({ temperature: 1.0, top_p: 0.95 });

/** Hermes 4.3 (NousResearch card): temperature 0.6, top_p 0.95, top_k 20. */
export const HERMES_SAMPLING: ModelSamplingTable = uniform({
  temperature: 0.6,
  top_p: 0.95,
  top_k: 20
});

/** ByteDance Seed-OSS-36B (card): temperature 1.1, top_p 0.95. */
export const SEED_OSS_SAMPLING: ModelSamplingTable = uniform({ temperature: 1.1, top_p: 0.95 });

/**
 * Inkling 2 Mini: temperature 1.0 (thinkingmachines generation_config.json);
 * top_p 1.0, top_k 0, min_p 0 (Unsloth "Inkling 2 Mini" guide). Named here so a
 * server that fills silent fields with its own top-k / min-p (llama.cpp) does
 * not narrow it. No penalty is published.
 */
export const INKLING2_SAMPLING: ModelSamplingTable = uniform({
  temperature: 1.0,
  top_p: 1.0,
  top_k: 0,
  min_p: 0
});
