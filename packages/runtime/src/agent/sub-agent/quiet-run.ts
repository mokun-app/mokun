/**
 * Quiet runs: an unattended agent that has nothing to report says so with one
 * language-free token instead of prose. The launcher asks for it, the run end
 * recognises it; no wording is ever matched.
 */

export const NOTIFY_MODES = ["always", "when_result", "never"] as const;

export type NotifyMode = (typeof NOTIFY_MODES)[number];

export const NOTHING_NEW_TOKEN = "[NOTHING_NEW]";

/** Appended to the run prompt of an unattended `when_result` agent. */
export const QUIET_RUN_INSTRUCTION = `If there is nothing new to report, answer with exactly ${NOTHING_NEW_TOKEN} and nothing else.`;

export function isNotifyMode(value: unknown): value is NotifyMode {
  return NOTIFY_MODES.includes(value as NotifyMode);
}

/** The written mode, else the default: `when_result` for agents with a schedule or folder trigger. */
export function effectiveNotifyMode(
  mode: NotifyMode | undefined,
  hasUnattendedTrigger: boolean
): NotifyMode {
  return mode ?? (hasUnattendedTrigger ? "when_result" : "always");
}

/** Whether a final answer is the "nothing new" token (surrounding whitespace ignored). */
export function isNothingNewAnswer(text: string | undefined): boolean {
  return text !== undefined && text.trim() === NOTHING_NEW_TOKEN;
}

interface AnswerMessage {
  role: string;
  text: string;
  audience?: string;
}

/** Text of the last visible assistant message: what the run ended on. */
export function finalAnswerOf(messages: readonly AnswerMessage[]): string | undefined {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i]!;
    if (message.role === "assistant" && message.audience !== "control") return message.text;
  }
  return undefined;
}
