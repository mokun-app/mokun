/**
 * Per-turn thinking-mode configuration extracted from AgentController.
 * Pure functions — no controller state.
 */

import type { ProviderMessage } from "../provider/openai-compatible-gateway.js";
import type { ChatThinkingMode } from "./theme.js";
import {
  resolveThinkingVariants,
  resolveThinkingWireFromLevel,
  type ThinkingWireConfig
} from "../models/thinking-variants.js";
import type { ReasoningCapability } from "../models/lmstudio-reasoning-capabilities.js";
import { normalizeChatThinkingModeForModel } from "../models/chat-thinking-capabilities.js";
import { detectOpenModelFamily } from "../models/open-model-family-policy.js";
import type { ReasoningEffortWire } from "../provider/openai-provider-types.js";

export type ThinkingModeWireExtras = {
  enable_thinking?: boolean;
  reasoning_effort?: ThinkingWireConfig["reasoning_effort"];
};

/** Settings / requested mode that freeze thinking off for the whole session. */
export function isThinkingDemotedForSubmit(chatThinkingMode: ChatThinkingMode): boolean {
  return chatThinkingMode === "fast" || chatThinkingMode === "off" || chatThinkingMode === "none";
}

/** A model's slot in `chatThinkingModeByModel`: the provider and the model id together. */
export function thinkingModeModelKey(model: {
  modelId: string;
  provider?: string | undefined;
}): string {
  return `${model.provider?.trim() ?? ""}|${model.modelId.trim()}`;
}

/** Which chats a level counts for: designs keep their own picks, every other chat shares the app's. */
export type ThinkingSurface = "chat" | "design";

/**
 * The level a design runs at until one is picked for designs on its model: a page is
 * judged on the page, and deeper thinking composes it unseen before the first draft.
 */
const DESIGN_THINKING_MODE: ChatThinkingMode = "low";

interface ThinkingSettings {
  chatThinkingMode?: ChatThinkingMode | undefined;
  chatThinkingModeByModel?: Record<string, ChatThinkingMode> | undefined;
  designThinkingModeByModel?: Record<string, ChatThinkingMode> | undefined;
}

/**
 * The app's level for one model: the level last picked on this surface while
 * that model was active, else the app setting (a design: `DESIGN_THINKING_MODE`).
 * Catalogs differ per model (a server may offer only off/on), so one app-wide
 * value would carry a level across models that do not have it.
 */
export function appThinkingModeForModel(
  settings: ThinkingSettings,
  /** Absent: the surface's fallback alone. */
  model?: { modelId: string; provider?: string | undefined },
  surface: ThinkingSurface = "chat"
): ChatThinkingMode {
  if (surface === "design") {
    const picked = model && settings.designThinkingModeByModel?.[thinkingModeModelKey(model)];
    return picked ?? DESIGN_THINKING_MODE;
  }
  return (
    (model ? settings.chatThinkingModeByModel?.[thinkingModeModelKey(model)] : undefined) ??
    settings.chatThinkingMode ??
    "auto"
  );
}

/**
 * Models whose last level is kept; the oldest pick leaves first.
 * @provenance cap
 */
const MAX_REMEMBERED_THINKING_MODELS = 64;

/** `byModel` with `mode` as the latest pick for `model` (newest last, bounded). */
export function rememberThinkingModeForModel(
  byModel: Record<string, ChatThinkingMode> | undefined,
  model: { modelId: string; provider?: string | undefined },
  mode: ChatThinkingMode
): Record<string, ChatThinkingMode> {
  const key = thinkingModeModelKey(model);
  const entries = Object.entries(byModel ?? {}).filter(([existing]) => existing !== key);
  entries.push([key, mode]);
  return Object.fromEntries(entries.slice(-MAX_REMEMBERED_THINKING_MODELS));
}

/**
 * The settings after a level was picked on a surface: remembered for the model it
 * was picked on, so switching back to that model brings it back. A design's pick
 * leaves the app's level alone.
 */
export function withThinkingPick<Settings extends ThinkingSettings>(
  settings: Settings,
  model: { modelId: string; provider?: string | undefined },
  mode: ChatThinkingMode,
  surface: ThinkingSurface
): Settings {
  const remembered = (byModel: ThinkingSettings["chatThinkingModeByModel"]) =>
    rememberThinkingModeForModel(byModel, model, mode);
  if (surface === "design") {
    return model.modelId
      ? {
          ...settings,
          designThinkingModeByModel: remembered(settings.designThinkingModeByModel)
        }
      : settings;
  }
  return {
    ...settings,
    chatThinkingMode: mode,
    ...(model.modelId
      ? { chatThinkingModeByModel: remembered(settings.chatThinkingModeByModel) }
      : {})
  };
}

/** The level a turn asks for: the chat's own (an agent's) before the app setting. */
export function resolveTurnThinkingMode(
  session: { chatThinkingMode?: ChatThinkingMode },
  appMode: ChatThinkingMode
): ChatThinkingMode {
  return session.chatThinkingMode ?? appMode;
}

/**
 * The level a turn really runs at on the active model: the chat's own or the
 * app setting, clamped onto the model's catalog (a missing choice resolves to
 * the model's default). The request and the state snapshot both read this, so
 * a client never re-derives it.
 */
export function resolveEffectiveThinkingLevel(
  session: { chatThinkingMode?: ChatThinkingMode },
  appMode: ChatThinkingMode,
  model: {
    modelId: string;
    provider?: string | undefined;
    discovered?: ReasoningCapability | undefined;
  }
): ChatThinkingMode {
  return normalizeChatThinkingModeForModel(
    resolveTurnThinkingMode(session, appMode),
    model.modelId,
    model.discovered,
    model.provider
  );
}

/**
 * The ONE `reasoning_effort` a session sends — on live turns and warm side
 * calls alike. Current llama.cpp renders a top-level
 * `reasoning_effort` into the chat template (froggeric/Qwen templates put its
 * instruction at the head of the system block, before the tools), so it may
 * change only when the user changes the thinking setting or the model — never
 * per submit ("hi" demotion) or per turn (structured tool mode). What the user
 * selected is what the server gets.
 */
export function resolveSessionReasoningEffort(input: {
  /** User setting freezes thinking off (`isThinkingDemotedForSubmit`). */
  thinkingDemoted: boolean;
  /** Session template thinking flag (`sessionTemplateThinking`). */
  templateThinking: boolean;
  reasoningEffort?: ReasoningEffortWire | undefined;
  disableEffort?: ReasoningEffortWire | undefined;
}): ReasoningEffortWire | undefined {
  if (input.thinkingDemoted) return input.disableEffort;
  return input.templateThinking ? input.reasoningEffort : undefined;
}

export function thinkingConfigForSession(
  chatThinkingMode: ChatThinkingMode,
  options?: { modelId?: string; provider?: string; discovered?: ReasoningCapability }
): ThinkingModeWireExtras {
  const modelId = options?.modelId ?? "";
  const variants = resolveThinkingVariants({
    modelId: modelId || "unknown",
    ...(options?.provider ? { provider: options.provider } : {}),
    ...(options?.discovered ? { discovered: options.discovered } : {})
  });
  const wire = resolveThinkingWireFromLevel({
    levelId: chatThinkingMode || variants.defaultId,
    variants
  });
  if (!wire.enable_thinking) {
    return { enable_thinking: false };
  }
  // No token budget: thinking is never cut client-side or demoted mid-run.
  return {
    enable_thinking: true,
    ...(wire.reasoning_effort && wire.reasoning_effort !== "none"
      ? { reasoning_effort: wire.reasoning_effort }
      : {})
  };
}

const DEEP_LEVEL_IDS = new Set(["deep", "high", "xhigh", "max"]);

/** The wire takes more than one thinking depth: `reasoning_effort` sets it, prose would only add more. */
function hasGradedThinkingDepth(
  modelId: string,
  provider: string | undefined,
  discovered: ReasoningCapability | undefined
): boolean {
  if (!modelId) return false;
  const variants = resolveThinkingVariants({
    modelId,
    ...(provider ? { provider } : {}),
    ...(discovered ? { discovered } : {})
  });
  const depths = new Set(
    variants.levels
      .map(
        (level) => resolveThinkingWireFromLevel({ levelId: level.id, variants }).reasoning_effort
      )
      .filter((effort) => effort !== undefined && effort !== "none")
  );
  return depths.size > 1;
}

/**
 * Soft nudges for families without graded wire depth (binary Qwen on/off).
 * Hard levers live in enable_thinking / reasoning_effort. `requested` is the
 * level the user (or the chat) asked for before it was clamped onto the
 * model: an on/off model serves every request that is not off at its one
 * "on" id, which some servers name `high`, so the depth nudge follows the
 * request (or `auto`), never that id alone.
 */
export function thinkingContextMessages(
  chatThinkingMode: ChatThinkingMode,
  requested: ChatThinkingMode = chatThinkingMode,
  modelId = "",
  provider?: string,
  discovered?: ReasoningCapability
): ProviderMessage[] {
  if (hasGradedThinkingDepth(modelId, provider, discovered)) return [];
  const id = chatThinkingMode.toLowerCase();
  const asked = requested.toLowerCase();
  // `/think` and `/no_think` are Qwen3's soft switches; any other model, Qwen4 included, reads them as stray text.
  const family = detectOpenModelFamily(modelId);
  const softSwitch = family === "qwen36" || family === "qwen3";
  if (id === "fast" || id === "off" || id === "none") {
    return [
      {
        role: "system",
        content: `[THINKING MODE: Off] Answer directly and concisely. Do not write out a reasoning section.${softSwitch ? " /no_think" : ""}`
      }
    ];
  }
  if (DEEP_LEVEL_IDS.has(id) && (DEEP_LEVEL_IDS.has(asked) || asked === "auto")) {
    return [
      {
        role: "system",
        content: `[THINKING MODE: Deep] Think carefully and thoroughly before answering, considering edge cases and alternatives.${softSwitch ? " /think" : ""}`
      }
    ];
  }
  return [];
}

export type { ReasoningEffortWire };
