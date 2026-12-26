/**
 * The life of one talk turn: it starts with its run, speaks the fed sentences
 * and cues, and ends once everything sent has been heard or skipped.
 */

import type { SpeechPlaybackQueue } from "../speech-playback-queue.js";
import type { ChunkLedger } from "./talk-ledger.js";
import type { TurnCues } from "./talk-cues.js";
import type { FedChunk, SegmentFeed } from "./talk-segment-feed.js";
import { submitTurn, type PendingTurn, type TalkRun } from "./talk-run.js";
import type { TalkSessionPorts } from "./talk-types.js";
import type { TalkStateWriter } from "./talk-state-writer.js";
import { followState } from "./talk-state-sync.js";

export interface TalkTurn {
  run: TalkRun;
  queue: SpeechPlaybackQueue;
  cues: TurnCues;
  feed: SegmentFeed;
  ledger: ChunkLedger;
  writer: TalkStateWriter;
}

export function speakFed(turn: TalkTurn, fed: readonly FedChunk[]): void {
  const { run, queue, cues, ledger, writer } = turn;
  if (run.muted) return;
  for (const { chunk, segment, ordinal } of fed) {
    const chunkId = `${run.turn}.${segment}.${ordinal}`;
    ledger.sent(chunkId, { segment, end: chunk.end });
    queue.enqueue({ chunkId, text: chunk.text, start: chunk.start, end: chunk.end });
  }
  if (fed.length > 0) {
    cues.answerStarted();
    writer.setPhase("speaking");
  }
}

/** The voice's own sentences belong to no message (empty range), so they never move the heard mark. */
export function speakCue(turn: TalkTurn, chunkId: string, text: string): void {
  turn.ledger.sent(chunkId, null);
  turn.queue.enqueue({ chunkId, text, start: 0, end: 0 });
  turn.writer.setPhase("speaking");
}

/** A chunk is off the ledger (played, or skipped because no audio came of it). */
export function afterSettled(turn: TalkTurn, kind: "answer" | "cue"): void {
  const { run, cues, ledger, writer } = turn;
  const idleCue = kind === "cue" && ledger.outstanding === 0 && !run.turnDone && !cues.answerSpoken;
  if (idleCue && writer.current().phase === "speaking") writer.setPhase("thinking");
  settleIfDone(turn);
}

/** The turn's state starts here, when its run does: a queued submit never disturbs the run before it. */
export function beginTalkTurn(turn: TalkTurn, next: PendingTurn): void {
  const { run, cues, feed, ledger, writer } = turn;
  run.pending = null;
  if (run.settleTimer) clearTimeout(run.settleTimer);
  run.settleTimer = null;
  run.locale = next.locale;
  run.turn++;
  ledger.reset();
  feed.reset();
  run.turnDone = false;
  run.muted = false;
  writer.patch({
    lastUserText: next.text,
    locale: run.locale,
    phase: "thinking",
    interruptedMessageId: undefined
  });
  cues.begin(run.turn);
}

export function settleIfDone(turn: TalkTurn): void {
  const { run, ledger, writer } = turn;
  if (run.turnDone && ledger.outstanding === 0 && writer.current().phase !== "interrupted")
    writer.setPhase("listening");
}

/** Hands one spoken or typed message to the conversation as the next turn. */
export function submitToTurn(
  turn: TalkTurn,
  ports: TalkSessionPorts,
  text: string,
  submitLocale: Parameters<typeof submitTurn>[2],
  clientMessageId: Parameters<typeof submitTurn>[3]
): ReturnType<typeof submitTurn> {
  const { run, cues, writer } = turn;
  return submitTurn(
    {
      run,
      ports,
      patch: writer.patch,
      setPhase: writer.setPhase,
      cues,
      settleIfDone: () => settleIfDone(turn),
      beginTurn: (next) => beginTalkTurn(turn, next),
      forgetSeenText: () => {
        run.seen = { ...run.seen, text: null };
      }
    },
    text,
    submitLocale,
    clientMessageId
  );
}

/** Follows the conversation's state for this talk session; returns the unsubscribe. */
export function followTalk(turn: TalkTurn, ports: TalkSessionPorts, startedAt: number): () => void {
  const { run, feed, cues, writer } = turn;
  const speak = (fed: readonly FedChunk[]): void => speakFed(turn, fed);
  const beginTurn = (next: PendingTurn): void => beginTalkTurn(turn, next);
  return ports.store.subscribe((state) =>
    followState(
      {
        run,
        ports,
        startedAt,
        feed,
        cues,
        writer,
        speak,
        beginTurn,
        settleIfDone: () => settleIfDone(turn)
      },
      state
    )
  );
}
