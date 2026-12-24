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
  const command = tool.presentation?.command ?? built.command;
  const program = tool.presentation?.program ?? built.program;
  const outcome = tool.presentation?.outcome ?? built.outcome;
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
    ...(command ? { command } : {}),
    ...(program ? { program } : {}),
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
