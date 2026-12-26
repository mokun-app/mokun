/**
 * Small pure helpers shared by `sub-agent-executor.ts`'s turn loop: history
 * compaction boundary detection and parent-write conflict detection.
 */

import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { findRecentSemanticStart } from "../turn/history/history-aging-policy.js";
import type { SubAgentConfig } from "./types.js";

/** Wrap a main-agent message the way the sub-agent sees it. */
export function formatParentMessage(message: string): string {
  return `## MESSAGE FROM THE MAIN AGENT\n${message.trim()}`;
}

/**
 * Drops the middle of a sub-agent conversation: the head (system prompts + brief),
 * a pruned-history notice, and the most recent `keepTurns` turns. Both cut
 * points sit between tool_calls groups — a head that ended on an assistant
 * `tool_calls` message would send its calls to the provider without results.
 */
export function pruneSubAgentMessages(
  messages: ProviderMessage[],
  keepInitial: number,
  keepTurns: number
): ProviderMessage[] {
  let headEnd = Math.min(keepInitial, messages.length);
  while (headEnd > 0 && (messages[headEnd]?.role === "tool" || messages[headEnd - 1]?.tool_calls)) {
    headEnd -= 1;
  }
  const recentStart = Math.max(headEnd, findRecentSemanticStart(messages, keepTurns));
  return [
    ...messages.slice(0, headEnd),
    {
      role: "system",
      content: "[Older message history was pruned to stay within context limits.]"
    },
    ...messages.slice(recentStart)
  ];
}

export function parentModifiedPath(
  parentFiles: SubAgentConfig["parentFilesModifiedThisSession"],
  targetPath: string
): boolean {
  if (!parentFiles) return false;
  if (parentFiles instanceof Map || (typeof parentFiles === "object" && "has" in parentFiles)) {
    return (parentFiles as ReadonlyMap<string, string>).has(targetPath);
  }
  return parentFiles.includes(targetPath);
}

/** Owner value a spawn batch books into the parent's `filesModifiedThisSession`. */
export const SUB_AGENT_WRITE_OWNER = "spawn_subagent";

/**
 * A path the parent authored itself. Files booked from earlier spawns are not
 * the parent's work: a follow-up fixer sub-agent must be able to repair them —
 * that is the router's only write lane.
 */
export function parentAuthoredPath(
  parentFiles: SubAgentConfig["parentFilesModifiedThisSession"],
  targetPath: string
): boolean {
  if (!parentFiles || !parentModifiedPath(parentFiles, targetPath)) return false;
  if ("get" in parentFiles) return parentFiles.get(targetPath) !== SUB_AGENT_WRITE_OWNER;
  return true;
}

export function parentModifiedPathSinceSpawn(
  parentFiles: SubAgentConfig["parentFilesModifiedThisSession"],
  filesAtSpawn: ReadonlyMap<string, string> | undefined,
  targetPath: string,
  generations?: ReadonlyMap<string, number>,
  generationsAtSpawn?: ReadonlyMap<string, number>
): boolean {
  if (!parentModifiedPath(parentFiles, targetPath)) return false;
  if (generations && generationsAtSpawn) {
    return (generations.get(targetPath) ?? 0) !== (generationsAtSpawn.get(targetPath) ?? 0);
  }
  if (!filesAtSpawn) return true;
  if (parentFiles instanceof Map || (typeof parentFiles === "object" && "get" in parentFiles)) {
    return (
      (parentFiles as ReadonlyMap<string, string>).get(targetPath) !== filesAtSpawn.get(targetPath)
    );
  }
  return true;
}

export function toolMessage(toolCallId: string, content: string): ProviderMessage {
  return { role: "tool" as const, tool_call_id: toolCallId, content };
}
