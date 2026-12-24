import type { ThinkingHelpKey } from "../agent/presentation/display-catalog/thinking-display.js";
import type { ChatThinkingMode } from "../settings/app-settings.js";
import type { ReasoningCapability } from "./lmstudio-reasoning-capabilities.js";
import {
  mapLegacyThinkingMode,
  normalizeThinkingLevelForModel,
  resolveThinkingVariants,
  type ThinkingLevel
} from "./thinking-variants.js";

/** Per-model thinking picker state exposed to the GUI. */
export interface ChatThinkingCapabilities {
  /** False for instruct-only models — the whole picker should be disabled. */
  controllable: boolean;
  /** Provider-/model-declared levels for the picker (OpenCode-style). */
  levels: ThinkingLevel[];
  /** Default level id when settings are empty or invalid. */
  defaultLevelId: string;
  /** Derived from `levels`; kept for Companion builds that predate the level list. */
  fastAvailable: boolean;
  autoAvailable: boolean;
  deepAvailable: boolean;
  /** Short help string for the toolbar when the control is limited or disabled. */
  helpText: string;
  /** Catalog key of `helpText` (shown in the client's UI language on the wire). */
  helpKey?: ThinkingHelpKey;
  /** True when derived from a live provider capability probe vs. static heuristics. */
  discovered: boolean;
}

function derivedCompatFlags(levels: ThinkingLevel[]): {
  fastAvailable: boolean;
  autoAvailable: boolean;
  deepAvailable: boolean;
} {
  const ids = new Set(levels.map((l) => l.id));
  return {
    fastAvailable: ids.has("off") || ids.has("none") || ids.has("fast") || ids.has("minimal"),
    autoAvailable: ids.has("auto") || ids.has("on") || ids.has("medium") || levels.length > 0,
    deepAvailable: ids.has("deep") || ids.has("high") || ids.has("xhigh") || ids.has("max")
  };
}

export function resolveChatThinkingCapabilities(
  modelId: string,
  discovered?: ReasoningCapability,
  provider?: string
): ChatThinkingCapabilities {
  const variants = resolveThinkingVariants({
    modelId,
    ...(provider ? { provider } : {}),
    ...(discovered ? { discovered } : {})
  });
  const compat = derivedCompatFlags(variants.levels);
  return {
    controllable: variants.controllable,
    levels: variants.levels,
    defaultLevelId: variants.defaultId,
    ...compat,
    helpText: variants.helpText,
    ...(variants.helpKey ? { helpKey: variants.helpKey } : {}),
    discovered: variants.discovered
  };
}

/** Clamp a stored/user-selected mode to what the active model can honor. */
export function normalizeChatThinkingModeForModel(
  mode: ChatThinkingMode,
  modelId: string,
  discovered?: ReasoningCapability,
  provider?: string
): ChatThinkingMode {
  return normalizeThinkingLevelForModel(mode, modelId, {
    ...(provider ? { provider } : {}),
    ...(discovered ? { discovered } : {})
  });
}

export { mapLegacyThinkingMode, resolveThinkingVariants };
export type { ThinkingLevel };
