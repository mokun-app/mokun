import type { ModelRuntimeProfile } from "./model-runtime-profile.js";
import { QWEN3_SAMPLING, QWEN4_SAMPLING } from "./sampling-policy.js";

type DefaultProfile = Omit<ModelRuntimeProfile, "idPattern" | "label">;

/** Catalog rows: Qwen 3 / 3.6 / 3.8 / 4 rows (data, in match order). */
export function qwenProfiles(DEFAULT_PROFILE: DefaultProfile): ModelRuntimeProfile[] {
  return [
    {
      // Qwen4-35B-A3B: hybrid thinking + vision, 1M ctx. Its template renders
      // system rows anywhere in the conversation, so late controls stay in place.
      ...DEFAULT_PROFILE,
      idPattern: /qwen4[-_/ ]*35b/i,
      label: "Qwen4-35B-A3B",
      maxContextTokens: 1_048_576,
      toolLoopMaxTokens: 65_536,
      finalMaxTokens: 32_768,
      supportsVision: true,
      reasoningMode: "thinking",
      disableReasoningRequestMode: "omit",
      preferStructuredToolCalls: true,
      preferredEditFormat: "hashline",
      sampling: QWEN4_SAMPLING
    },
    {
      // Qwen3.8-27B: hybrid thinking + vision, 256K–1M ctx.
      // Chat template raises "System message must be at the beginning." for any
      // non-leading system row (same contract as Qwen3.6-27B) — fold late
      // controls via renderStrictLocalMessageSequence.
      ...DEFAULT_PROFILE,
      idPattern: /qwen3\.?8[-_/ ]*27b/i,
      label: "Qwen3.8-27B",
      maxContextTokens: 262_144,
      toolLoopMaxTokens: 65_536,
      finalMaxTokens: 32_768,
      supportsVision: true,
      reasoningMode: "thinking",
      systemPlacement: "leading_only",
      disableReasoningRequestMode: "omit",
      sampling: QWEN3_SAMPLING
    },
    {
      // Qwen3.8-2.4T-A95B (Max): thinking-only open weights; same thinking row.
      ...DEFAULT_PROFILE,
      idPattern: /qwen3\.?8[-_/ ]*(?:2\.?4t|max|a95b)/i,
      label: "Qwen3.8-Max",
      maxContextTokens: 262_144,
      toolLoopMaxTokens: 65_536,
      finalMaxTokens: 32_768,
      reasoningMode: "thinking",
      systemPlacement: "leading_only",
      disableReasoningRequestMode: "omit",
      sampling: QWEN3_SAMPLING
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /qwen3\.?6[-_/ ]*35b[-_/ ]*a3b/i,
      label: "Qwen3.6-35B-A3B",
      maxContextTokens: 262_144,
      // Single-file deliverables (a self-contained HTML app/game) can be several
      // thousand lines — an 8k (or even 16k) cap truncated the write mid-string
      // and left an empty file. `max_tokens` is only a CEILING (the model stops
      // when done, so normal tool turns are unaffected), so we lift it high enough
      // to emit a large file in one shot. `resolveCompletionBudget` still clamps it
      // to what the served window leaves after the prompt, and workspace_append
      // chunking remains the fallback for anything larger.
      toolLoopMaxTokens: 65_536,
      finalMaxTokens: 32_768,
      // Family supports vision when loaded with mmproj / a VL projector. Serving
      // without a projector is learned live in vision-serving-capability.ts —
      // do not downgrade the catalog for a temporary text-only load.
      supportsVision: true,
      reasoningMode: "thinking",
      // LM Studio's v1 stream now emits early `tool_call.start` events for this
      // profile (e.g. "Tool name generated: create_presentation"). Keep tool
      // turns streaming so the GUI can surface the placeholder immediately.
      nonStreamingTools: false,
      disableReasoningRequestMode: "omit",
      // Grammar-constrained tool envelope: this 3B-active MoE emits malformed /
      // duplicate tool JSON often enough that a server-enforced schema is more
      // reliable. The envelope preserves reasoning + parallel calls.
      preferStructuredToolCalls: true,
      sampling: QWEN3_SAMPLING,
      speculativeDecoding: {
        kind: "mtp",
        hint: "Qwen3.6 ships built-in MTP: load an -mtp model variant and enable speculative decoding (llama-server: --spec-type draft-mtp --spec-draft-n-max 2; LM Studio: enable speculative decoding on the MTP variant) for ~1.4–2.2× decode speed."
      }
    },
    {
      // Qwen3.6-27B: dense multimodal model with vision, 1M context
      ...DEFAULT_PROFILE,
      idPattern: /qwen3\.?6[-_/ ]*27b/i,
      label: "Qwen3.6-27B",
      maxContextTokens: 1_048_576,
      // See 35B note: lift the ceiling so large single-file writes fit in one shot
      // (chunking stays as the fallback). max_tokens is a ceiling, not a target.
      toolLoopMaxTokens: 65_536,
      finalMaxTokens: 32_768,
      supportsVision: true,
      reasoningMode: "thinking",
      // The audited Qwen3.6-27B template rejects non-leading system rows.
      systemPlacement: "leading_only",
      disableReasoningRequestMode: "omit",
      sampling: QWEN3_SAMPLING,
      speculativeDecoding: {
        kind: "mtp",
        hint: "Qwen3.6 ships built-in MTP: load an -mtp model variant and enable speculative decoding (llama-server: --spec-type draft-mtp --spec-draft-n-max 2; LM Studio: enable speculative decoding on the MTP variant) for ~1.4–2.2× decode speed."
      }
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /qwen3[-_/ ]*coder[-_/ ]*30b[-_/ ]*a3b/i,
      label: "Qwen3-Coder-30B-A3B-Instruct",
      maxContextTokens: 262_144,
      // Coding model — large single-file writes are the norm; lift the ceiling so
      // they aren't truncated mid-file (see Qwen3.6-35B note).
      toolLoopMaxTokens: 65_536,
      finalMaxTokens: 32_768,
      reasoningMode: "non-thinking",
      disableReasoningRequestMode: "omit",
      preferStructuredToolCalls: true,
      preferredEditFormat: "hashline",
      sampling: QWEN3_SAMPLING
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /qwen3[-_/ ]*30b[-_/ ]*a3b/i,
      label: "Qwen3-30B-A3B",
      maxContextTokens: 131_072,
      reasoningMode: "thinking",
      disableReasoningRequestMode: "omit",
      preferStructuredToolCalls: true,
      preferredEditFormat: "hashline",
      sampling: QWEN3_SAMPLING
    },
    {
      // Remaining Qwen3 / 3.5 / 3.8 aliases not covered by the sized rows above.
      ...DEFAULT_PROFILE,
      idPattern: /qwen3(?:\.?[568])?\b/i,
      label: "Qwen3",
      maxContextTokens: 131_072,
      reasoningMode: "thinking",
      disableReasoningRequestMode: "omit",
      sampling: QWEN3_SAMPLING
    }
  ];
}
