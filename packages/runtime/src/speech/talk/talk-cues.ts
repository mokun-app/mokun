/**
 * The voice's own short sentences during a talk turn: a status line when a
 * tool step starts in silence, and a filler when the first sound is late.
 * Words come from the display catalog by the step's icon family, in the talk
 * locale — nothing is composed per call, nothing reaches the transcript.
 */

import type { AgentState } from "../../agent/agent-store-types.js";
import { talkPhrasesFor } from "../../agent/presentation/display-catalog/talk-phrases.js";
import { resolveDisplayLocale } from "../../agent/presentation/display-locale.js";
import type { PresentationIcon, TurnStepSnapshot } from "../../agent/presentation/types.js";

/**
 * How long after an utterance was handed over the voice waits for a first
 * sound before it says a filler.
 * @provenance design
 */
export const FILLER_AFTER_MS = 1_500;

/** The tool step running right now while the answer is silent. */
export function runningToolStep(state: AgentState): TurnStepSnapshot | undefined {
  if (!state.generating || (state.streamingText ?? "") !== "") return undefined;
  const steps = state.liveTurnPresentation?.steps ?? [];
  return steps.findLast((step) => step.kind === "tool" && step.phase === "running");
}

export function statusCue(locale: string, icon: PresentationIcon): string {
  return talkPhrasesFor(resolveDisplayLocale(locale)).status[icon];
}

export function fillerCue(locale: string): string {
  return talkPhrasesFor(resolveDisplayLocale(locale)).filler;
}

export interface TurnCues {
  /** A new user turn: forgets the last one's cues and arms the filler. */
  begin(turn: number): void;
  /** The turn's answer text went to the voice: no cue is said after it. */
  answerStarted(): void;
  /** A tool step started: says its status sentence unless something was said already. */
  status(icon: PresentationIcon): void;
  /** Stops the filler timer (turn over, barge-in, stop). */
  clear(): void;
  readonly answerSpoken: boolean;
}

/**
 * At most one cue per turn, never after the answer began. `canSpeak` is the
 * session's gate (running turn, not muted); `say` hands the sentence to its voice.
 */
export function createTurnCues(
  locale: () => string,
  canSpeak: () => boolean,
  say: (chunkId: string, text: string) => void
): TurnCues {
  let turn = 0;
  let cued = false;
  let answerSpoken = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function clear(): void {
    if (timer) clearTimeout(timer);
    timer = null;
  }

  function once(text: string): void {
    if (!canSpeak() || cued || answerSpoken) return;
    cued = true;
    clear();
    say(`${turn}.c.0`, text);
  }

  return {
    begin(next) {
      turn = next;
      cued = false;
      answerSpoken = false;
      clear();
      timer = setTimeout(() => {
        if (turn === next) once(fillerCue(locale()));
      }, FILLER_AFTER_MS);
      timer.unref?.();
    },
    answerStarted() {
      answerSpoken = true;
      clear();
    },
    status: (icon) => once(statusCue(locale(), icon)),
    clear,
    get answerSpoken() {
      return answerSpoken;
    }
  };
}
