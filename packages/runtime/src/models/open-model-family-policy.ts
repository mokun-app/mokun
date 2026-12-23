import type { ModelRuntimeProfile } from "./model-runtime-profile.js";
import type { ReasoningCapability } from "./lmstudio-reasoning-capabilities.js";
import { routedAuthor, unwrapRoutedModelId } from "./model-identity.js";
import { templateKwargsForRequest } from "./template-reasoning-probe.js";

export type OpenModelFamily =
  | "qwen4"
  | "qwen36"
  | "qwen3"
  | "gpt-oss"
  | "gemma4"
  | "glm"
  | "mistral2026"
  | "deepseek"
  | "kimi"
  | "minimax"
  | "nemotron"
  | "granite"
  | "mimo"
  | "ling"
  | "hy"
  | "step"
  | "seed-oss"
  | "hermes"
  | "inkling"
  | "llama"
  | "generic";

/**
 * The one open-weight family classifier (dialect choice, template kwargs,
 * thinking picker all read it). Order matters where ids overlap: derivatives
 * keep their base name, so a fine-tune family (Hermes on Seed-OSS, Nemotron
 * on Llama) is tested before its base.
 */
const FAMILY_PATTERNS: ReadonlyArray<readonly [OpenModelFamily, RegExp]> = [
  ["qwen4", /qwen4/],
  ["qwen36", /qwen3\.?[568]/],
  ["qwen3", /qwen3/],
  ["gpt-oss", /gpt[-_/ ]*oss/],
  ["glm", /\bglm[-_/ ]*\d|chatglm/],
  ["gemma4", /gemma[-_/ ]*4|gemma4/],
  [
    "mistral2026",
    /mistral[-_/ ]*(?:small[-_/ ]*4|medium[-_/ ]*3\.?5|3\b|2603|26\.0[34])|devstral[-_/ ]*2|magistral|ministral[-_/ ]*3|leanstral/
  ],
  ["deepseek", /deepseek/],
  ["kimi", /kimi/],
  ["minimax", /minimax/],
  ["nemotron", /nemotron/],
  ["granite", /granite/],
  ["mimo", /\bmimo\b/],
  ["inkling", /inkling/],
  ["ling", /\bling[-_/ ]*\d/],
  ["hy", /\bhy[-_/ ]*[34]\b|hunyuan/],
  ["step", /\bstep[-_/ ]*3/],
  ["hermes", /hermes/],
  ["seed-oss", /seed[-_/ ]*oss/],
  ["llama", /llama/]
];

/**
 * Families pinned by the open-weight conformance matrix
 * (`open-weight-conformance.inventory.test.ts`): detection, thinking switch,
 * leaked tool-call and thinking markup. The inventory fails when a family has
 * no row, so "certified" is always backed by a test.
 */
export const CONFORMANCE_FAMILIES: readonly OpenModelFamily[] = FAMILY_PATTERNS.map(
  ([family]) => family
);

/** True when a local model belongs to a family the conformance matrix pins. */
export function isOpenWeightFamilyCertified(modelId: string): boolean {
  return detectOpenModelFamily(modelId) !== "generic";
}

export function detectOpenModelFamily(modelId: string): OpenModelFamily {
  const normalized = modelId.toLowerCase();
  for (const [family, pattern] of FAMILY_PATTERNS) {
    if (pattern.test(normalized)) return family;
  }
  return "generic";
}

/**
 * Whether OpenAI-style reasoning controls (`reasoning_effort`,
 * `thinking_budget`) may go on the wire at all. `"omit"` means the serving
 * stack or chat template rejects or ignores them, so the payload stays clean.
 *
 * Exported because the trace must not claim a control was sent when this says
 * it is dropped — a recorded `thinking_budget` that never reached the provider
 * sent one debugging pass down the wrong path entirely.
 */
export function shouldSendReasoningControls(profile: ModelRuntimeProfile): boolean {
  return profile.disableReasoningRequestMode !== "omit";
}

export function buildProviderReasoningExtensions(args: {
  modelId: string;
  modelProfile: ModelRuntimeProfile;
  enableThinking: boolean;
  thinkingBudget?: number;
  /** The session's `reasoning_effort`: picks the level of a template plan. */
  reasoningEffort?: string;
  /** What the server said about the model; a template plan replaces the family switch. */
  served?: ReasoningCapability;
}): Record<string, unknown> {
  const family = detectOpenModelFamily(args.modelId);
  const extensions: Record<string, unknown> = {};

  if (
    shouldSendReasoningControls(args.modelProfile) &&
    args.enableThinking &&
    args.thinkingBudget &&
    args.thinkingBudget > 0
  ) {
    extensions.thinking_budget = args.thinkingBudget;
  }

  const kwargs = args.served?.templateKwargs
    ? templateKwargsForRequest(args.served, args.enableThinking, args.reasoningEffort)
    : thinkingTemplateKwargs(args.modelId, family, args.enableThinking);
  if (kwargs && Object.keys(kwargs).length > 0) extensions.chat_template_kwargs = kwargs;
  return extensions;
}

/**
 * The thinking switches inference servers pass to templates by convention
 * (`chat_template_kwargs`): a template reads the ones it knows and ignores the
 * rest. `preserve_thinking` keeps earlier reasoning in the rendered history,
 * so a thinking session's prompt prefix stays the one the server cached.
 */
function conventionalThinkingKwargs(enableThinking: boolean): Record<string, unknown> {
  return enableThinking
    ? { enable_thinking: true, thinking: true, preserve_thinking: true }
    : { enable_thinking: false, thinking: false };
}

/**
 * Chat-template kwargs that switch thinking for an endpoint that shows
 * neither declared levels nor its template (vLLM, LM Studio, Ollama). The
 * boolean switches are the convention above; rows remain only for templates
 * whose switch is a string value, read from their official templates:
 *
 * - MiniMax M3: `thinking_mode: "disabled"` (default adaptive). M2 cannot disable.
 * - Hy3/Hy4: `reasoning_effort` `no_think` | `high`.
 * - Mistral Small 4 / Medium 3.5: `reasoning_effort` `none` (default) | `high`.
 * - Inkling: `reasoning_effort: "none"` disables.
 *
 * Only sent to loopback serving (the caller gates it); hosted providers use
 * their own wire fields. Stable per session unless the user flips thinking.
 */
function thinkingTemplateKwargs(
  modelId: string,
  family: OpenModelFamily,
  enableThinking: boolean
): Record<string, unknown> | undefined {
  switch (family) {
    case "minimax":
      return /minimax[-_/ ]*m3/.test(modelId.toLowerCase()) && !enableThinking
        ? { thinking_mode: "disabled" }
        : undefined;
    case "hy":
      return { reasoning_effort: enableThinking ? "high" : "no_think" };
    case "mistral2026":
      return { reasoning_effort: enableThinking ? "high" : "none" };
    case "inkling":
      return enableThinking ? undefined : { reasoning_effort: "none" };
    default:
      return conventionalThinkingKwargs(enableThinking);
  }
}

/**
 * Some LM Studio / llama.cpp builds silently drop
 * `chat_template_kwargs.enable_thinking` on the OpenAI-compatible REST path for
 * the Qwen3.x "thinking-by-default" families (reproduced for qwen3.5 / qwen3.6 /
 * qwen3.8). The toggle never reaches the
 * Jinja template, so "Fast / no-think" requests still emit a full reasoning block
 * that consumes the whole token budget.
 *
 * The reliable, template-independent workaround is to prefill an already-closed,
 * empty thinking block as a trailing assistant message. The model continues the
 * assistant turn *after* the closed block, so it skips reasoning entirely and
 * writes the answer directly. Returns the prefill message, or undefined when the
 * model/family needs no workaround (thinking enabled, or a family that honors
 * the kwarg). Qwen4 is one of those: its template closes the block itself, so a
 * prefilled one would follow it as a second, untrained block.
 */
/** Closed empty thinking block for Qwen3 / Qwen3.6 no-think tool turns (KV-stable). */
export const QWEN_NO_THINK_ANCHOR_CONTENT = "<think>\n\n</think>\n\n";

export function buildNoThinkPrefillMessage(args: {
  modelId: string;
  enableThinking: boolean;
}): { role: "assistant"; content: string } | undefined {
  if (args.enableThinking) return undefined;
  const family = detectOpenModelFamily(args.modelId);
  if (family !== "qwen36" && family !== "qwen3") return undefined;
  return { role: "assistant", content: QWEN_NO_THINK_ANCHOR_CONTENT };
}

function resolveGptOssReasoningLevel(args: {
  enableThinking: boolean;
  responseMode: "chat" | "code";
  requestedEffort?: "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
}): "low" | "medium" | "high" {
  if (!args.enableThinking) return "low";
  const effort = args.requestedEffort;
  if (effort === "none" || effort === "minimal" || effort === "low") return "low";
  if (effort === "medium") return "medium";
  if (effort === "high" || effort === "xhigh" || effort === "max") return "high";
  return args.responseMode === "chat" ? "medium" : "high";
}

export function buildModelFamilySystemHint(args: {
  modelId: string;
  enableThinking: boolean;
  responseMode: "chat" | "code";
  reasoningEffort?: "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
}): string | undefined {
  if (detectOpenModelFamily(args.modelId) !== "gpt-oss") return undefined;
  const level = resolveGptOssReasoningLevel({
    enableThinking: args.enableThinking,
    responseMode: args.responseMode,
    ...(args.reasoningEffort ? { requestedEffort: args.reasoningEffort } : {})
  });
  return `Reasoning: ${level}`;
}

/**
 * Hosted thinking dialect of a model id, routed ids included (`z-ai/glm-5.3`).
 * Version-shaped (K3 vs K2, GLM-5.3 vs 5.2, grok-4.3+), never a per-snapshot
 * allowlist; the wire shaping and the thinking picker both read it.
 */
export type HostedThinkingFamily =
  | "deepseek"
  | "kimi-k3"
  | "kimi-k2"
  | "glm-forced"
  | "glm-toggle"
  | "minimax-m3"
  | "minimax-m2"
  | "grok-effort"
  | "claude"
  | "other";

export function detectHostedThinkingFamily(modelId: string): HostedThinkingFamily {
  const author = routedAuthor(modelId);
  const id = unwrapRoutedModelId(modelId).toLowerCase();

  if (author === "deepseek" || /deepseek/i.test(id)) return "deepseek";

  if (/kimi[-_/ ]*k3\b|^k3(?:$|[.\-_/])/.test(id) || (author === "moonshotai" && /k3/.test(id))) {
    return "kimi-k3";
  }
  if (/kimi[-_/ ]*k2[-_/ ]*instruct\b/.test(id)) return "other";
  if (/kimi[-_/ ]*k2\b/.test(id)) return "kimi-k2";

  if (/\bglm[-_/ ]*5\.?[3-9]\b/.test(id) || /\bglm[-_/ ]*4\.?7\b/.test(id)) return "glm-forced";
  if (
    /\bglm[-_/ ]*(?:5(?:\.?[12])?|4\.?[56])\b|chatglm/.test(id) ||
    author === "z-ai" ||
    author === "zai"
  ) {
    return "glm-toggle";
  }

  if (/minimax[-_/ ]*m3\b/.test(id)) return "minimax-m3";
  if (/minimax[-_/ ]*m2/.test(id)) return "minimax-m2";

  if (xaiSupportsReasoningEffort(id)) return "grok-effort";

  if (author === "anthropic" || /(?:^|[./])claude[-_.]/.test(id)) return "claude";

  return "other";
}

/** grok-4.3 and later accept reasoning_effort; grok-4.20 and bare grok-4 do not. */
export function xaiSupportsReasoningEffort(modelId: string): boolean {
  const id = unwrapRoutedModelId(modelId).toLowerCase();
  if (/^grok-4\.20(?:$|[.\-_/])/.test(id)) return false;
  const minor = id.match(/^grok-4\.(\d+)/);
  if (!minor?.[1]) return false;
  const n = Number(minor[1]);
  return Number.isFinite(n) && n >= 3 && n !== 20;
}

/** Claude generation from an id (`claude-opus-5.5`, `claude-opus-4-6`, `claude-3-5-sonnet`). */
function claudeVersionOfId(id: string): { major: number; minor: number } | undefined {
  const dotted = id.match(/claude[-_/ ]*(?:opus|sonnet|haiku|fable|mythos)?[-_/ ]*(\d+)\.(\d+)/);
  if (dotted) return { major: Number(dotted[1]), minor: Number(dotted[2]) };
  const dashed = id.match(/claude[-_/ ]*(?:opus|sonnet|haiku|fable|mythos)[-_/ ]*(\d+)[-_/ ](\d+)/);
  if (dashed) return { major: Number(dashed[1]), minor: Number(dashed[2]) };
  const majorOnly = id.match(
    /claude[-_/ ]*(?:opus|sonnet|haiku|fable|mythos)[-_/ ]*(\d+)(?:$|[.\-_/])/
  );
  if (majorOnly) return { major: Number(majorOnly[1]), minor: 0 };
  const legacy = id.match(/claude[-_/ ]*(\d+)[-_/ ](\d+)/);
  if (legacy) return { major: Number(legacy[1]), minor: Number(legacy[2]) };
  return undefined;
}

export function claudeVersion(modelId: string): { major: number; minor: number } | undefined {
  return claudeVersionOfId(unwrapRoutedModelId(modelId));
}

export interface AnthropicModelShape {
  /** Fable / Mythos: thinking cannot be switched off. */
  alwaysOnThinking: boolean;
  /** `thinking: { type: "adaptive" }` instead of `budget_tokens` (Claude 4.6+, Claude 5, Fable, Mythos). */
  adaptiveThinking: boolean;
  /** Mid-history `role: "system"` rows are accepted (Fable / Mythos 5+, Opus 4.8+). */
  interleavedSystem: boolean;
}

/** What the Anthropic Messages wire accepts for a model id; the one table the wire reads. */
export function anthropicModelShape(modelId: string): AnthropicModelShape {
  const id = unwrapRoutedModelId(modelId);
  const version = claudeVersionOfId(id);
  const major = version?.major ?? 0;
  const minor = version?.minor ?? 0;
  const atLeast = (wantMajor: number, wantMinor: number) =>
    major > wantMajor || (major === wantMajor && minor >= wantMinor);
  if (/fable|mythos/.test(id)) {
    return { alwaysOnThinking: true, adaptiveThinking: true, interleavedSystem: atLeast(5, 0) };
  }
  return {
    alwaysOnThinking: false,
    adaptiveThinking:
      major >= 5 ||
      (major === 4 && minor >= 6) ||
      /claude[-_/ ]*(?:opus|sonnet)[-_/ ]*5\b/.test(id),
    interleavedSystem: /opus/.test(id) && atLeast(4, 8)
  };
}

export interface GeminiModelShape {
  generation: number | undefined;
  tier: "pro" | "flash" | "flash-lite" | "other";
}

/** Generation and tier of a Gemini id; rolling `-latest` aliases track generation 3. */
export function geminiModelShape(modelId: string): GeminiModelShape {
  const id = modelId
    .trim()
    .toLowerCase()
    .replace(/^models\//, "");
  const version = /gemini-(\d+)(?:\.(\d+))?/.exec(id);
  const generation = version ? Number(version[1]) + Number(version[2] ?? 0) / 10 : undefined;
  const has = (token: string) => new RegExp(`(?:^|[-_./])${token}(?:$|[-_./])`).test(id);
  const tier = has("flash-lite")
    ? "flash-lite"
    : has("flash")
      ? "flash"
      : has("pro")
        ? "pro"
        : "other";
  if (generation === undefined && /^gemini-(?:pro|flash|flash-lite)-latest$/.test(id)) {
    return { generation: 3, tier };
  }
  return { generation, tier };
}
