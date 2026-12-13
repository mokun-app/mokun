export type ChatStreamRevealMode = "smooth" | "instant";

export interface AnswerPresentationInput {
  streamRevealMode: ChatStreamRevealMode;
  /** User saw answer characters stream live this submit. */
  didRevealLiveAnswerText: boolean;
  /** Generation ended with committed assistant text. */
  hasCommittedAnswer: boolean;
  committedAnswerText: string;
}

export interface AnswerPresentationDecision {
  /** Run post-commit reveal when the answer was buffered. */
  useSettlingReveal: boolean;
  /** Typewriter pacing vs instant snap on reveal. */
  revealMode: ChatStreamRevealMode;
}

/**
 * Single policy for the answer paths (live stream, settling replay of an answer
 * that arrived without live text). Swift mirrors this
 * via chatStreamRevealMode.
 */
export function resolveAnswerPresentation(
  input: AnswerPresentationInput
): AnswerPresentationDecision {
  const hasAnswer = input.committedAnswerText.trim().length > 0;
  const useSettlingReveal = hasAnswer && !input.didRevealLiveAnswerText && input.hasCommittedAnswer;

  return {
    useSettlingReveal,
    revealMode: input.streamRevealMode
  };
}
