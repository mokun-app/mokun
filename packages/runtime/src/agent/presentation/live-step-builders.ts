import { randomUUID } from "node:crypto";
import { buildAnswerPresentation } from "./build-thinking-presentation.js";
import { outlineStamp } from "./conversation-outline.js";
import { buildToolPresentation } from "./build-tool-presentation.js";
import { phrasesOf } from "./live-step-fields.js";
import type { LiveTurnSeedEntry } from "./live-turn-seed.js";
import type { TurnStepSnapshot } from "../../contracts/presentation-types.js";

export function seededToolStep(
  tool: Extract<LiveTurnSeedEntry, { kind: "tool" }>,
  fallbackStartedAt: number
): TurnStepSnapshot {
  const failed = tool.isError === true;
  const startedAt = tool.startedAt ?? fallbackStartedAt;
  const built = buildToolPresentation({
    toolName: tool.toolName,
    phase: failed ? "failed" : "completed",
    isError: failed,
    startedAt
  });
  const id = `step_tool_${randomUUID().slice(0, 8)}`;
  const subtitle = tool.presentation?.subtitle ?? built.subtitle;
  const targetPath = tool.presentation?.targetPath ?? built.targetPath;
  const targetPaths = tool.presentation?.targetPaths ?? built.targetPaths;
  const command = tool.presentation?.command ?? built.command;
  const program = tool.presentation?.program ?? built.program;
  const outcome = tool.presentation?.outcome ?? built.outcome;
  const tone = tool.presentation?.tone;
  return {
    id,
    kind: "tool",
    phase: failed ? "failed" : "completed",
    title: tool.presentation?.title ?? built.title,
    summary: tool.presentation?.summary ?? built.summary,
    ...phrasesOf(tool.presentation ?? built),
    icon: tool.presentation?.icon ?? built.icon,
    toolCallId: tool.toolCallId,
    toolName: tool.toolName,
    ...outlineStamp(tool.presentation),
    startedAt,
    completedAt: tool.completedAt ?? Date.now(),
    ...(built.mcpServer ? { mcpServer: built.mcpServer } : {}),
    ...(subtitle ? { subtitle } : {}),
    ...(targetPath ? { targetPath } : {}),
    ...(targetPaths ? { targetPaths } : {}),
    ...(command ? { command } : {}),
    ...(program ? { program } : {}),
    ...(tone ? { tone } : {}),
    ...(outcome ? { outcome } : {}),
    ...(tool.presentation?.additions !== undefined
      ? { additions: tool.presentation.additions }
      : {}),
    ...(tool.presentation?.deletions !== undefined
      ? { deletions: tool.presentation.deletions }
      : {}),
    ...(tool.presentation?.fileChanges ? { fileChanges: tool.presentation.fileChanges } : {})
  };
}

/** The rail paints mid-turn prose in place of its message row — the full text, never a label. */
export function answerStep(text: string, messageId: string): TurnStepSnapshot {
  const presentation = buildAnswerPresentation({ text, phase: "completed" });
  const now = Date.now();
  return {
    id: `step_answer_${randomUUID().slice(0, 8)}`,
    kind: "answer",
    phase: "completed",
    title: presentation.title,
    summary: text,
    messageId,
    ...phrasesOf(presentation),
    icon: presentation.icon,
    startedAt: now,
    completedAt: now
  };
}

/**
 * A rail rebuilt from the open user turn in transcript order. A persisted
 * segment is cumulative from the turn start, so it replaces what came before
 * it; tools and prose after it append (each once).
 */
export function seededRail(
  entries: readonly LiveTurnSeedEntry[],
  turnStartedAt: number
): { steps: TurnStepSnapshot[]; toolStepIds: Map<string, string>; startedAt: number } {
  let steps: TurnStepSnapshot[] = [];
  const toolStepIds = new Map<string, string>();
  let startedAt = turnStartedAt;
  for (const entry of entries) {
    if (entry.kind === "segment") {
      steps = entry.steps.map((step) => ({ ...step }));
      toolStepIds.clear();
      for (const step of steps) {
        if (step.toolCallId) toolStepIds.set(step.toolCallId, step.id);
      }
      const first = steps[0]?.startedAt;
      if (first !== undefined) startedAt = Math.min(startedAt, first);
      continue;
    }
    if (entry.kind === "answer") {
      const text = entry.text.trim();
      // A message a persisted rail already paints (a run stopped after mid-turn narration).
      if (!text || steps.some((step) => step.messageId === entry.messageId)) continue;
      steps.push(answerStep(text, entry.messageId));
      continue;
    }
    if (toolStepIds.has(entry.toolCallId)) continue;
    if (entry.startedAt !== undefined) startedAt = Math.min(startedAt, entry.startedAt);
    const step = seededToolStep(entry, startedAt);
    toolStepIds.set(entry.toolCallId, step.id);
    steps.push(step);
  }
  return { steps, toolStepIds, startedAt };
}
