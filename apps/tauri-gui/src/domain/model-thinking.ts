/**
 * The thinking levels one model offers (`getThinkingVariants`): the ids the chat
 * picker uses, worded in the UI language by the runtime. An empty list means
 * the model has no thinking control (or the answer was unusable): the editor
 * then offers no level. Re-exported by `domain/agents.ts`, whose routes it belongs to.
 */

import { isRecord } from "./is-record.js";

export interface ThinkingLevelView {
  id: string;
  label: string;
}

export interface ModelThinkingView {
  levels: ThinkingLevelView[];
  /** The level the model runs at when nothing is chosen; "" when it names none. */
  defaultLevelId: string;
  /** The level a design on the model runs at; absent when the model has no choice. */
  designLevelId?: string;
}

/** A `getThinkingVariants` result; null for a malformed payload. */
export function readModelThinking(result: unknown): ModelThinkingView | null {
  if (!isRecord(result)) return null;
  if (result.controllable !== true || !Array.isArray(result.levels))
    return { levels: [], defaultLevelId: "" };
  return {
    levels: result.levels.flatMap((level) =>
      isRecord(level) && typeof level.id === "string" && typeof level.label === "string"
        ? [{ id: level.id, label: level.label }]
        : []
    ),
    defaultLevelId: typeof result.defaultLevelId === "string" ? result.defaultLevelId : "",
    ...(typeof result.designLevelId === "string" ? { designLevelId: result.designLevelId } : {})
  };
}
