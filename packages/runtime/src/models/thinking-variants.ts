/**
 * OpenCode-style thinking variants: the levels a model/provider can honor,
 * resolved from live discovery (LM Studio) or a static family catalog.
 *
 * The chat picker renders `levels`; selection ids map to wire knobs via
 * `resolveThinkingWireFromLevel`. Legacy fast/auto/deep remain aliases.
 */

import type { ReasoningCapability } from "./lmstudio-reasoning-capabilities.js";
import {
  detectHostedThinkingFamily,
  detectOpenModelFamily,
  type HostedThinkingFamily
} from "./open-model-family-policy.js";
import { resolveOpenAiChatWireKind } from "./model-identity.js";
import { resolveModelRuntimeProfile } from "./model-runtime-profile.js";
import {
  THINKING_HELP_EN,
  THINKING_LABELS_EN,
  type ThinkingHelpKey,
  type ThinkingLabelKey
} from "../agent/presentation/display-catalog/thinking-display.js";

export interface ThinkingLevel {
  id: string;
  label: string;
  /** Catalog key of `label` (display catalog); absent when the label is the id itself. */
  labelKey?: ThinkingLabelKey;
}

export interface ThinkingVariants {
  controllable: boolean;
  levels: ThinkingLevel[];
  defaultId: string;
  helpText: string;
  /** Catalog key of `helpText` (display catalog). */
  helpKey?: ThinkingHelpKey;
  discovered: boolean;
  /** Server-declared aliases (`max` → `xhigh`): a stored value outside `levels` keeps its meaning. */
  aliases?: Record<string, string>;
}

/** A level labelled from the catalog (`labelKey`), or by its own id when the catalog has none. */
function level(id: string, labelKey?: ThinkingLabelKey): ThinkingLevel {
  const key =
    labelKey ?? (Object.hasOwn(THINKING_LABELS_EN, id) ? (id as ThinkingLabelKey) : undefined);
  return key ? { id, label: THINKING_LABELS_EN[key], labelKey: key } : { id, label: id };
}

/** A help text with its catalog key. */
function help(key: ThinkingHelpKey): { helpText: string; helpKey: ThinkingHelpKey } {
  return { helpText: THINKING_HELP_EN[key], helpKey: key };
}

type VariantShape = Omit<ThinkingVariants, "helpText" | "helpKey">;

function isOffLevel(id: string): boolean {
  return id === "off" || id === "none";
}

/**
 * The picker help says what the levels cannot show: whether thinking can be
 * turned off and whether the other levels set its depth. One text per shape,
 * whatever the source or family; `unknown_support` and `instruct_only` are
 * facts about the evidence, not the shape.
 */
function shapeHelpKey(levels: readonly ThinkingLevel[]): ThinkingHelpKey {
  const canDisable = levels.some((entry) => isOffLevel(entry.id));
  const depths = levels.length - (canDisable ? 1 : 0);
  if (canDisable) return depths > 1 ? "levels" : "on_off";
  return depths > 1 ? "always_on_levels" : "always_on";
}

function shaped(shape: VariantShape, key?: ThinkingHelpKey): ThinkingVariants {
  return { ...shape, ...help(key ?? shapeHelpKey(shape.levels)) };
}

function levelsFromIds(ids: string[]): ThinkingLevel[] {
  return ids.map((id) => level(id));
}

function looksOpenAiReasoning(modelId: string): boolean {
  const id = modelId.replace(/^[^/]+\//, "").toLowerCase();
  return /gpt[-_/ ]*oss/.test(id) || resolveOpenAiChatWireKind(modelId) !== "standard";
}

/** Map LM Studio / provider option tokens onto canonical level ids. */
export function canonicalizeThinkingOption(raw: string): string {
  const o = raw.trim().toLowerCase();
  if (o === "off" || o === "false") return "off";
  if (o === "on" || o === "true") return "on";
  if (o === "default") return "auto";
  return o;
}

/**
 * Levels the server declares — or its served template tells apart — are taken
 * as they are: their order, default and aliases. A model whose template tells
 * only none/high apart shows just off/on; one with four levels, four.
 */
function variantsFromDeclared(declared: ReasoningCapability): ThinkingVariants {
  const ids = [...new Set(declared.allowedOptions.map(canonicalizeThinkingOption))];
  const defaultId =
    declared.defaultOption && ids.includes(canonicalizeThinkingOption(declared.defaultOption))
      ? canonicalizeThinkingOption(declared.defaultOption)
      : (ids.find((id) => !isOffLevel(id)) ?? ids[0]!);
  // Ids stay the wire values; labels read as a switch when the model knows only on/off.
  const onOff = ids.length === 2 && ids.some(isOffLevel);
  const levels = ids.map((id) =>
    isOffLevel(id) ? level(id, "off") : onOff ? level(id, "on") : level(id)
  );
  return shaped({
    controllable: ids.length > 1,
    levels,
    defaultId,
    discovered: true,
    ...(declared.aliases ? { aliases: declared.aliases } : {})
  });
}

function variantsFromDiscovered(discovered: ReasoningCapability): ThinkingVariants {
  if (discovered.source !== "lmstudio" && discovered.allowedOptions.length > 0) {
    return variantsFromDeclared(discovered);
  }
  const options = discovered.allowedOptions.map(canonicalizeThinkingOption);
  const unique = [...new Set(options.filter(Boolean))];
  if (unique.length === 0) {
    const ids = discovered.canDisable ? ["off", "on"] : ["on"];
    if (discovered.supportsEffortLevels) ids.push("low", "medium", "high");
    return shaped({
      controllable: true,
      levels: levelsFromIds(ids),
      defaultId: "on",
      discovered: true
    });
  }

  // Prefer provider order; ensure off/none appear first when present.
  const ordered = unique.sort((a, b) => {
    const rank = (id: string) => (isOffLevel(id) ? 0 : id === "on" || id === "auto" ? 1 : 2);
    return rank(a) - rank(b) || unique.indexOf(a) - unique.indexOf(b);
  });
  const defaultId =
    ordered.find((id) => id === "on" || id === "auto" || id === "medium" || id === "high") ??
    ordered[ordered.length - 1]!;
  return shaped({
    controllable: true,
    levels: levelsFromIds(ordered),
    defaultId,
    discovered: true
  });
}

/** A family's levels and default, for an endpoint that reports none. */
function familyLevels(ids: string[], defaultId: string): ThinkingVariants {
  return shaped({ controllable: true, levels: levelsFromIds(ids), defaultId, discovered: false });
}

/** Documented levels and default of each hosted thinking dialect (`detectHostedThinkingFamily`). */
const HOSTED_FAMILY_LEVELS: Readonly<
  Partial<Record<HostedThinkingFamily, readonly [levels: readonly string[], defaultId: string]>>
> = {
  "kimi-k3": [["low", "high", "max"], "high"],
  "kimi-k2": [["off", "on"], "on"],
  "glm-forced": [["low", "high", "max"], "high"],
  "glm-toggle": [["off", "low", "high", "max"], "high"],
  "minimax-m2": [["on"], "on"],
  "minimax-m3": [["off", "on"], "on"],
  "grok-effort": [["none", "low", "medium", "high"], "high"],
  deepseek: [["off", "low", "high", "max"], "high"]
};

/** Claude's levels: Fable / Mythos always think; the adaptive generations add `low`. */
function claudeLevels(modelId: string): ThinkingVariants {
  const id = modelId.toLowerCase();
  if (/claude[-_/ ]*(?:fable|mythos)/.test(id)) return familyLevels(["low", "high", "max"], "high");
  const adaptive =
    /claude[-_/ ]*(?:opus|sonnet)[-_/ ]*5\b/.test(id) ||
    /claude[-_/ ]*(?:opus|sonnet)[-_/ ]*4[-_/ ]*[6-9]/.test(id);
  return familyLevels(adaptive ? ["off", "low", "high", "max"] : ["off", "high", "max"], "high");
}

/** Hosted APIs' documented levels; an endpoint that reports its own never reaches these. */
function hostedFamilyVariants(modelId: string, provider?: string): ThinkingVariants | undefined {
  const hostedFamily = detectHostedThinkingFamily(modelId);
  if (provider === "anthropic" || hostedFamily === "claude") return claudeLevels(modelId);
  const row = HOSTED_FAMILY_LEVELS[hostedFamily];
  if (row) return familyLevels([...row[0]], row[1]);
  if (provider === "gemini" || /gemini/.test(modelId.toLowerCase())) {
    return familyLevels(["off", "low", "medium", "high"], "medium");
  }
  if (looksOpenAiReasoning(modelId) || detectOpenModelFamily(modelId) === "gpt-oss") {
    return familyLevels(["none", "minimal", "low", "medium", "high", "xhigh"], "medium");
  }
  return undefined;
}

function staticFamilyVariants(modelId: string, provider?: string): ThinkingVariants {
  const profile = resolveModelRuntimeProfile(modelId);
  const family = detectOpenModelFamily(modelId);

  if (profile.reasoningMode === "non-thinking") {
    return shaped(
      { controllable: false, levels: [], defaultId: "auto", discovered: false },
      "instruct_only"
    );
  }
  const hosted = hostedFamilyVariants(modelId, provider);
  if (hosted) return hosted;

  // Families whose template has an on/off thinking switch, for an endpoint
  // that shows neither declared levels nor its template.
  if (
    family === "qwen4" ||
    family === "qwen36" ||
    family === "qwen3" ||
    family === "nemotron" ||
    family === "granite" ||
    family === "mimo" ||
    family === "ling" ||
    family === "hermes" ||
    family === "hy" ||
    family === "inkling"
  ) {
    return familyLevels(["off", "on"], "on");
  }
  if (family === "gemma4" || family === "mistral2026") {
    return familyLevels(["off", "low", "medium", "high"], "medium");
  }
  return shaped(
    {
      controllable: true,
      levels: levelsFromIds(["off", "auto", "high"]),
      defaultId: "auto",
      discovered: false
    },
    profile.reasoningMode === "unknown" ? "unknown_support" : undefined
  );
}

export function resolveThinkingVariants(args: {
  modelId: string;
  provider?: string;
  discovered?: ReasoningCapability;
}): ThinkingVariants {
  if (args.discovered) {
    return variantsFromDiscovered(args.discovered);
  }
  return staticFamilyVariants(args.modelId, args.provider);
}

/** Legacy Fast/Auto/Deep → catalog id for the active variants. */
export function mapLegacyThinkingMode(mode: string, variants: ThinkingVariants): string {
  const ids = new Set(variants.levels.map((l) => l.id));
  if (ids.has(mode)) return mode;
  const alias = variants.aliases?.[mode.toLowerCase()];
  if (alias && ids.has(alias)) return alias;

  // Off is one choice whatever a catalog calls it: a server that names its
  // disabled level `none` must not turn an `off` into its default (thinking on).
  if (mode === "fast" || mode === "off" || mode === "none") {
    if (ids.has("off")) return "off";
    if (ids.has("none")) return "none";
    if (ids.has("minimal")) return "minimal";
    if (ids.has("low")) return "low";
  }
  if (mode === "deep") {
    if (ids.has("max")) return "max";
    if (ids.has("xhigh")) return "xhigh";
    if (ids.has("high")) return "high";
    if (ids.has("on")) return "on";
  }
  if (mode === "auto") {
    if (ids.has(variants.defaultId)) return variants.defaultId;
    if (ids.has("auto")) return "auto";
    if (ids.has("on")) return "on";
    if (ids.has("medium")) return "medium";
  }
  return variants.defaultId;
}

export function normalizeThinkingLevelForModel(
  mode: string,
  modelId: string,
  options?: { provider?: string; discovered?: ReasoningCapability }
): string {
  const variants = resolveThinkingVariants({
    modelId,
    ...(options?.provider ? { provider: options.provider } : {}),
    ...(options?.discovered ? { discovered: options.discovered } : {})
  });
  if (!variants.controllable || variants.levels.length === 0) return "auto";
  return mapLegacyThinkingMode(mode, variants);
}

export interface ThinkingWireConfig {
  enable_thinking: boolean;
  reasoning_effort?: "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
}

/**
 * Map a selected level id onto wire knobs. Auto / unknown ids think at `high`.
 * Token budgets are never clamped — small models need long CoT, and a mid-run
 * thinking cut would flip chat_template_kwargs / no-think prefill (KV bust).
 * Levels still contribute reasoning_effort.
 */
export function resolveThinkingWireFromLevel(args: {
  levelId: string;
  variants: ThinkingVariants;
}): ThinkingWireConfig {
  const id = mapLegacyThinkingMode(args.levelId, args.variants);

  if (id === "off" || id === "none" || id === "fast") {
    return { enable_thinking: false, reasoning_effort: "none" };
  }

  let wire: ThinkingWireConfig;
  if (id === "minimal") {
    wire = { enable_thinking: true, reasoning_effort: "minimal" };
  } else if (id === "low") {
    wire = { enable_thinking: true, reasoning_effort: "low" };
  } else if (id === "medium") {
    wire = { enable_thinking: true, reasoning_effort: "medium" };
  } else if (id === "high" || id === "deep") {
    wire = { enable_thinking: true, reasoning_effort: "high" };
  } else if (id === "xhigh") {
    wire = { enable_thinking: true, reasoning_effort: "xhigh" };
  } else if (id === "max") {
    wire = { enable_thinking: true, reasoning_effort: "max" };
  } else if (id === "on") {
    wire = { enable_thinking: true };
  } else {
    wire = { enable_thinking: true, reasoning_effort: "high" };
  }

  return wire;
}
