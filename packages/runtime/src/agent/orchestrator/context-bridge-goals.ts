import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { messageContentText } from "../../provider/openai-provider-types.js";
import { latinEquivalentCutIndex, latinEquivalentLength } from "../../utils/text-segmentation.js";
import {
  bridgeMessageText,
  isOutsideTaskStart,
  isUntrustedBridgeSource
} from "./context-bridge-source.js";
import { authoredOrOutsideStub } from "../provenance/user-authored-text.js";

/** Heading the deterministic bridge and the model reply both use for the goal. */
const BRIDGE_GOAL_SECTION_RE = /^#{2,3}\s*Goal\s*$/im;

export const WORKPLAN_BLOCK_MARKER = "[WORKPLAN — HOST NORMALIZED]";

/**
 * Goal bullets of an existing bridge document, or an empty list.
 *
 * Each compaction summarizes a NEWER region than the last one, so after the
 * second compaction the region no longer contains the user's request — the goal
 * would silently degrade to "(unknown)" and the compacted history would have
 * forgotten what the task was.
 */
function extractBridgeGoalLines(text: string): string[] {
  const match = BRIDGE_GOAL_SECTION_RE.exec(text);
  if (!match || match.index === undefined) return [];
  const goals: string[] = [];
  for (const line of text.slice(match.index + match[0].length).split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith("#")) break;
    if (!trimmed.startsWith("- ")) break;
    const value = trimmed.slice(2).trim();
    if (value && value !== "(unknown)" && value !== "(none)") goals.push(value.slice(0, 200));
  }
  return goals;
}

/** `Goal:` line of the harness workplan block, when one is in the anchors. */
function extractWorkplanGoal(text: string): string | undefined {
  if (!text.includes(WORKPLAN_BLOCK_MARKER)) return undefined;
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("Goal:")) {
      const value = trimmed.slice("Goal:".length).trim();
      if (value) return value.slice(0, 200);
    }
  }
  return undefined;
}

/** @provenance design */
const GOAL_TEXT_FLOOR = 20;

/** A user row as a goal line: its own words, or the outside-task stub when it started from a command or side task. */
function bridgeGoalText(message: ProviderMessage, raw: string): string {
  const text = authoredOrOutsideStub(raw, bridgeMessageText(message), GOAL_TEXT_FLOOR);
  if (latinEquivalentLength(text) <= GOAL_TEXT_FLOOR) return "";
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.slice(0, latinEquivalentCutIndex(flat, 200));
}

/**
 * Goal bullets in region order: the compacted region's own user request, the
 * previous bridge (KEEP_INITIAL is zero, so after the first compaction the
 * earlier bridge is itself part of the region), a retained earlier bridge, the
 * harness workplan goal, then the oldest surviving user request.
 */
export function resolveBridgeGoals(
  messages: readonly ProviderMessage[],
  goalAnchors: readonly ProviderMessage[] | undefined
): string[] {
  const goals: string[] = [];
  for (const message of messages) {
    if (message.role !== "user") continue;
    const raw = messageContentText(message.content);
    if (!raw) continue;
    if (!isOutsideTaskStart(message, raw) && isUntrustedBridgeSource(message, raw, messages)) {
      continue;
    }
    const text = bridgeGoalText(message, raw);
    if (goals.length < 3 && text !== "") goals.push(text);
  }
  if (goals.length === 0) {
    for (const message of messages) {
      if (message.role !== "system") continue;
      const text = messageContentText(message.content);
      if (!text.includes("## INTERMEDIATE CONTEXT BRIDGE")) continue;
      goals.push(...extractBridgeGoalLines(text));
      if (goals.length > 0) break;
    }
  }
  if (goals.length === 0) {
    for (const anchor of goalAnchors ?? []) {
      const text = messageContentText(anchor.content);
      if (!text) continue;
      goals.push(...extractBridgeGoalLines(text));
      if (goals.length > 0) break;
    }
  }
  if (goals.length === 0) {
    for (const anchor of goalAnchors ?? []) {
      const workplanGoal = extractWorkplanGoal(messageContentText(anchor.content));
      if (workplanGoal) {
        goals.push(workplanGoal);
        break;
      }
    }
  }
  if (goals.length === 0) {
    for (const anchor of goalAnchors ?? []) {
      if (anchor.role !== "user") continue;
      const text = bridgeGoalText(anchor, messageContentText(anchor.content));
      if (text !== "") {
        goals.push(text);
        break;
      }
    }
  }
  return goals;
}
