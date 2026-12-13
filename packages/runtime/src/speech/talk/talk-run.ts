/**
 * What a talk session knows about its turns, and how a submitted turn meets the
 * run: a turn's state begins when its run starts, never when a follow-up is
 * only admitted behind a run that is still generating.
 */

import type { TurnCues } from "./talk-cues.js";
import type { TalkStateWriter } from "./talk-state-writer.js";
import type { TalkSessionPorts, TalkSubmitResult } from "./talk-types.js";

/** A submitted turn whose run has not started yet. */
export interface PendingTurn {
  text: string;
  locale: string;
}

export interface TalkRun {
  /** BCP-47 tag the reply is spoken in. */
  locale: string;
  turn: number;
  /** Bumped by every submit: a barge-in that waited for the run drops its tail when a newer submit owns the turn. */
  epoch: number;
  pending: PendingTurn | null;
  turnDone: boolean;
  /** Set by a barge-in until the next user turn: what the run still streams is not spoken. */
  muted: boolean;
  stopped: boolean;
  settleTimer: ReturnType<typeof setTimeout> | null;
  /** The conversation state as last followed. */
  seen: { text: string | null; generating: boolean; status: string };
}

export function createTalkRun(locale: string, streamingText: string | null): TalkRun {
  return {
    locale,
    turn: 0,
    epoch: 0,
    pending: null,
    turnDone: true,
    muted: false,
    stopped: false,
    settleTimer: null,
    seen: { text: streamingText, generating: false, status: "" }
  };
}

export interface SubmitEnv {
  run: TalkRun;
  ports: TalkSessionPorts;
  patch: TalkStateWriter["patch"];
  setPhase: TalkStateWriter["setPhase"];
  cues: TurnCues;
  settleIfDone(): void;
  beginTurn(next: PendingTurn): void;
  /** The store's text is no longer the one last seen (the turn starts over). */
  forgetSeenText(): void;
}

/**
 * Sends a turn through the composer. Idle: the caption and the thinking look
 * show at once. While a run generates, the turn waits as `pending` and the
 * running turn is left alone; the run's start (`beginTurn`) takes it over.
 */
export async function submitTurn(
  env: SubmitEnv,
  text: string,
  submitLocale: string,
  clientMessageId: string | undefined
): Promise<TalkSubmitResult> {
  const { run, ports } = env;
  const idle = !ports.store.getState().generating;
  const mine: PendingTurn = { text, locale: submitLocale };
  const previous = run.pending;
  const submitted = ++run.epoch;
  run.pending = mine;
  if (idle) {
    run.locale = submitLocale;
    env.patch({
      lastUserText: text,
      locale: submitLocale,
      phase: "thinking",
      interruptedMessageId: undefined
    });
  }
  const result = await ports.submit(text, clientMessageId);
  const latest = run.epoch === submitted;
  if (result.duplicate) {
    if (run.pending === mine) run.pending = previous;
    if (idle && latest) env.settleIfDone();
  } else if (!result.success) {
    if (run.pending === mine) run.pending = null;
    if (idle && latest) {
      env.cues.clear();
      run.turnDone = true;
      env.setPhase("listening");
    }
  } else if (!result.queued && run.pending === mine) {
    // The run started without the store showing a start: the turn begins now.
    env.forgetSeenText();
    env.beginTurn(mine);
  }
  return result;
}
