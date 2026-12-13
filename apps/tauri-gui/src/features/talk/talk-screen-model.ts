/**
 * What the talk screen shows, decided from the session and the chat: the phase line, the answer
 * being spoken, the Escape key. Pure; the components draw it. Swift twin: the facts of
 * `TalkModeView`.
 */

import type { TalkBeingPhase } from "../../domain/talk-being.js";
import type { TalkState } from "../../domain/talk-state.js";
import { readCachedChatMessage } from "../../domain/presentation.js";
import { uiText } from "../../i18n/ui-text.js";
import type { TalkStage } from "../../application/speech/talk-types.js";
import { latinEquivalentLength } from "./talk-lyrics.js";

/** An answer this long (Latin-equivalent) is read as lyrics, with the being made smaller. @provenance design */
const LONG_ANSWER_LENGTH = 140;

/** The orb's diameter on a desktop window. @provenance design */
export const BEING_SIZE = 210;
/** The orb once the answer is long enough to need the room. @provenance design */
export const COMPACT_BEING_SIZE = 120;

/** The one line under the being: what the conversation is doing. */
export function talkPhaseText(input: {
  stage: TalkStage;
  phase: TalkBeingPhase;
  awaitsAnswer: boolean;
}): string {
  switch (input.phase) {
    case "idle":
      return uiText(input.stage === "starting" ? "talk.screen.starting" : "talk.screen.connecting");
    case "listening":
      return uiText("talk.screen.listening");
    case "thinking":
      return uiText(input.awaitsAnswer ? "talk.screen.awaiting" : "talk.screen.thinking");
    case "speaking":
      return uiText("talk.screen.speaking");
    case "interrupted":
      return uiText("talk.screen.interrupted");
  }
}

/**
 * The answer on screen: the live text of the stretch being written, else the last answer of
 * this session. While the run thinks nothing of the previous turn is shown.
 */
export function talkAnswerText(input: {
  streamingText: string | null;
  messages: ReadonlyArray<unknown>;
  runtime: TalkState | null;
  phase: TalkBeingPhase;
}): string {
  const { runtime } = input;
  if (runtime === null) return "";
  if (input.streamingText) return input.streamingText;
  if (input.phase === "thinking") return "";
  for (let index = input.messages.length - 1; index >= 0; index -= 1) {
    const message = readCachedChatMessage(input.messages[index]);
    if (
      message?.role === "assistant" &&
      message.audience !== "control" &&
      message.talk?.startedAt === runtime.startedAt &&
      message.text !== ""
    ) {
      return message.text;
    }
  }
  return "";
}

/** The being gives way to a long answer. */
export function talkBeingSize(answer: string): number {
  return latinEquivalentLength(answer) > LONG_ANSWER_LENGTH ? COMPACT_BEING_SIZE : BEING_SIZE;
}

/** Escape stops the answer while it is spoken, and ends the conversation otherwise. */
export function talkEscapeAction(phase: TalkBeingPhase): "interrupt" | "end" {
  return phase === "speaking" ? "interrupt" : "end";
}

/** The turn is over: all of it has been said. */
export function talkAnswerSettled(phase: TalkBeingPhase): boolean {
  return phase === "listening" || phase === "interrupted";
}
