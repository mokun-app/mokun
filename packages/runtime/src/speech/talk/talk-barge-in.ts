/** What a barge-in does after the run was cancelled: wait for it to settle, then cut the transcript to what was heard. */

import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { SpeechPlaybackQueue } from "../speech-playback-queue.js";
import type { SpeechStream } from "../speech-stream.js";
import type { ChunkLedger } from "./talk-ledger.js";
import type { TurnCues } from "./talk-cues.js";
import type { TalkRun } from "./talk-run.js";
import type { SegmentFeed, SegmentRecord } from "./talk-segment-feed.js";
import type { TalkStateWriter } from "./talk-state-writer.js";
import { cutTranscriptToHeard, type PlayedMark } from "./talk-truncate.js";
import type { TalkSessionPorts } from "./talk-types.js";

/**
 * How long the being stays in its "interrupted" look before it listens again.
 * @provenance design
 */
const INTERRUPTED_SETTLE_MS = 700;

/**
 * How long a barge-in waits for the cancelled run to settle before the
 * transcript is cut regardless.
 * @provenance design
 */
const RUN_SETTLE_TIMEOUT_MS = 2_000;

/** Resolves once the run is over (`generating` false) or the settle window passed. */
export function runSettled(store: TalkSessionPorts["store"]): Promise<void> {
  if (!store.getState().generating) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      off();
      resolve();
    };
    const off = store.subscribe((state) => {
      if (!state.generating) done();
    });
    const timer = setTimeout(done, RUN_SETTLE_TIMEOUT_MS);
    timer.unref?.();
  });
}

/** Cuts the stored answer (and the model's history of it) to the last chunk played; marks the interrupted message. */
export function cutToHeard(
  ports: TalkSessionPorts,
  segments: readonly SegmentRecord[],
  played: PlayedMark | null,
  writer: TalkStateWriter
): void {
  try {
    cutTranscript(ports, segments, played, writer);
  } catch (error) {
    noteSuppressedError("talk-barge-in.cutToHeard", error, "best-effort");
  }
}

function cutTranscript(
  ports: TalkSessionPorts,
  segments: readonly SegmentRecord[],
  played: PlayedMark | null,
  writer: TalkStateWriter
): void {
  const cut = cutTranscriptToHeard(ports.store.getState().messages, segments, played);
  if (cut.kind === "none") return;
  if (cut.kind === "cut") {
    ports.store.setState((prev) => ({ ...prev, messages: cut.messages }));
    ports.cutHistory(cut.original, cut.kept);
    ports.persist();
  }
  writer.patch({ interruptedMessageId: cut.messageId });
}

export interface InterruptEnv {
  run: TalkRun;
  ports: TalkSessionPorts;
  stream: SpeechStream;
  queue: SpeechPlaybackQueue;
  cues: TurnCues;
  feed: SegmentFeed;
  ledger: ChunkLedger;
  writer: TalkStateWriter;
}

/**
 * Barge-in: stops the voice and the run, cuts the transcript to what was heard,
 * and lets the being listen again shortly. When a submit arrived while the run
 * settled, the transcript is still cut from what this barge-in saw, but the
 * new turn's state is left alone.
 */
export async function interruptTalk(env: InterruptEnv, reason: string): Promise<void> {
  const { run, ports, ledger, writer } = env;
  const phase = writer.current().phase;
  if (run.stopped || phase === "listening" || phase === "interrupted") return;
  run.muted = true;
  env.cues.clear();
  env.stream.push({ kind: "interrupt", reason });
  env.queue.abort();
  writer.setPhase("interrupted");
  ports.cancelRun();
  const saw = {
    epoch: run.epoch,
    turn: run.turn,
    segments: env.feed.segments(),
    heard: ledger.heard
  };
  await runSettled(ports.store);
  if (run.stopped) return;
  cutToHeard(ports, saw.segments, run.turn === saw.turn ? ledger.heard : saw.heard, writer);
  if (run.epoch !== saw.epoch) return;
  run.turnDone = true;
  ledger.reset();
  if (run.settleTimer) clearTimeout(run.settleTimer);
  run.settleTimer = setTimeout(() => {
    if (!run.stopped && run.epoch === saw.epoch) writer.setPhase("listening");
  }, INTERRUPTED_SETTLE_MS);
  run.settleTimer.unref?.();
}
