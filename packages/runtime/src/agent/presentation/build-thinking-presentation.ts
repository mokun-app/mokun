import { STEP_TITLES_EN } from "../../display-catalog/step-titles-en.js";
import type { MessagePresentation } from "../../contracts/presentation-types.js";

export function buildThinkingPresentation(input: {
  reasoningPreview: string;
  phase?: MessagePresentation["phase"];
  startedAt?: number;
  completedAt?: number;
}): MessagePresentation {
  const trimmed = input.reasoningPreview.trim();
  const firstLine = trimmed.split(/\n+/).find((line) => line.trim().length > 0) ?? "Thinking";
  const title = firstLine.length > 72 ? `${firstLine.slice(0, 69)}…` : firstLine;
  const durationMs =
    input.startedAt && input.completedAt
      ? Math.max(0, input.completedAt - input.startedAt)
      : undefined;

  return {
    kind: "thinking",
    phase: input.phase ?? "running",
    title: STEP_TITLES_EN.thinking,
    summary: title,
    phrases: { title: { key: "thinking" } },
    icon: "memory",
    ...(durationMs !== undefined ? { thinkingDurationMs: durationMs } : {}),
    ...(input.startedAt ? { startedAt: input.startedAt } : {}),
    ...(input.completedAt ? { completedAt: input.completedAt } : {})
  };
}

export function buildAnswerPresentation(input: {
  text: string;
  phase?: MessagePresentation["phase"];
}): MessagePresentation {
  const trimmed = input.text.trim();
  // Message-level label only: the text itself is the message's `text`. Rail
  // `answer` steps carry the full prose (`LiveTurnTracker.answerStep`).
  const summary = trimmed.length > 4000 ? `${trimmed.slice(0, 3997)}…` : trimmed || "Answer";

  return {
    kind: "answer",
    phase: input.phase ?? "completed",
    title: STEP_TITLES_EN.answer,
    phrases: { title: { key: "answer" } },
    summary,
    icon: "tool"
  };
}
