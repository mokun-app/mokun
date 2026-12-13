/**
 * The talk session of one conversation: while it is on, the conversation's
 * streamed answer is spoken (audio frames) or announced (text frames) on its
 * stream, the being's state (`TalkState`) rides the conversation's state, and a
 * barge-in stops everything and cuts the transcript to what was heard. State
 * lives on the instance, one per conversation (`speech-host.ts` keeps them).
 */

import { traceSpeechChunk } from "../speech-trace.js";
import type { SpeechStream } from "../speech-stream.js";
import { createSpeechPlaybackQueue, type SpeechPlaybackQueue } from "../speech-playback-queue.js";
import { createChunkLedger } from "./talk-ledger.js";
import { createTurnCues } from "./talk-cues.js";
import { createSegmentFeed, type FedChunk, type SegmentFeed } from "./talk-segment-feed.js";
import { interruptTalk } from "./talk-barge-in.js";
import { createTalkRun, submitTurn, type PendingTurn } from "./talk-run.js";
import { createTalkStateWriter } from "./talk-state-writer.js";
import { followState } from "./talk-state-sync.js";
export { talkStatusOf } from "./talk-state-sync.js";
import type { TalkSession, TalkSessionPorts, TalkStartOptions } from "./talk-types.js";

function createTalkQueue(
  ports: TalkSessionPorts,
  options: TalkStartOptions,
  stream: SpeechStream,
  locale: () => string,
  onSkipped: (chunkId: string) => void
): SpeechPlaybackQueue {
  return createSpeechPlaybackQueue({
    stream,
    synthesizer: ports.synthesizer,
    output: options.output,
    voice: () => ports.settings(),
    lang: locale,
    onSkipped
  });
}

export function createTalkSession(ports: TalkSessionPorts, options: TalkStartOptions): TalkSession {
  const stream = ports.streams.open({ sessionId: ports.sessionId, kind: "talk" });
  const feed: SegmentFeed = createSegmentFeed();
  const run = createTalkRun(options.locale, ports.store.getState().streamingText);
  const ledger = createChunkLedger();
  const queue = createTalkQueue(
    ports,
    options,
    stream,
    () => run.locale,
    (chunkId) => {
      const kind = run.stopped ? null : ledger.skip(chunkId);
      if (kind) afterSettled(kind);
    }
  );
  const startedAt = Date.now();

  const writer = createTalkStateWriter(ports.store, () => ({
    active: true,
    phase: "listening",
    locale: run.locale,
    output: options.output,
    streamId: stream.id,
    startedAt
  }));
  const { current, patch, setPhase } = writer;

  function speak(fed: readonly FedChunk[]): void {
    if (run.muted) return;
    for (const { chunk, segment, ordinal } of fed) {
      const chunkId = `${run.turn}.${segment}.${ordinal}`;
      ledger.sent(chunkId, { segment, end: chunk.end });
      queue.enqueue({ chunkId, text: chunk.text, start: chunk.start, end: chunk.end });
    }
    if (fed.length > 0) {
      cues.answerStarted();
      setPhase("speaking");
    }
  }

  /** The voice's own sentences belong to no message (empty range), so they never move the heard mark. */
  const cues = createTurnCues(
    () => run.locale,
    () => !run.muted && !run.stopped && !run.turnDone,
    (chunkId, text) => {
      ledger.sent(chunkId, null);
      queue.enqueue({ chunkId, text, start: 0, end: 0 });
      setPhase("speaking");
    }
  );

  /** A chunk is off the ledger (played, or skipped because no audio came of it). */
  function afterSettled(kind: "answer" | "cue"): void {
    const idleCue =
      kind === "cue" && ledger.outstanding === 0 && !run.turnDone && !cues.answerSpoken;
    if (idleCue && current().phase === "speaking") setPhase("thinking");
    settleIfDone();
  }

  /** The turn's state starts here, when its run does: a queued submit never disturbs the run before it. */
  function beginTurn(next: PendingTurn): void {
    run.pending = null;
    if (run.settleTimer) clearTimeout(run.settleTimer);
    run.settleTimer = null;
    run.locale = next.locale;
    run.turn++;
    ledger.reset();
    feed.reset();
    run.turnDone = false;
    run.muted = false;
    patch({
      lastUserText: next.text,
      locale: run.locale,
      phase: "thinking",
      interruptedMessageId: undefined
    });
    cues.begin(run.turn);
  }

  function settleIfDone(): void {
    if (run.turnDone && ledger.outstanding === 0 && current().phase !== "interrupted")
      setPhase("listening");
  }

  const unsubscribe = ports.store.subscribe((state) =>
    followState(
      { run, ports, startedAt, feed, cues, writer, speak, beginTurn, settleIfDone },
      state
    )
  );
  patch({
    phase: "listening",
    locale: run.locale,
    output: options.output,
    streamId: stream.id,
    startedAt
  });

  const session: TalkSession = {
    streamId: stream.id,
    state: current,
    async submit(text, submitLocale, clientMessageId) {
      const trimmed = text.trim();
      if (run.stopped || trimmed === "") return { success: false, reason: "empty message" };
      return submitTurn(
        {
          run,
          ports,
          patch,
          setPhase,
          cues,
          settleIfDone,
          beginTurn,
          forgetSeenText: () => {
            run.seen = { ...run.seen, text: null };
          }
        },
        trimmed,
        submitLocale,
        clientMessageId
      );
    },
    played(chunkId) {
      traceSpeechChunk("played", chunkId);
      const kind = run.stopped ? null : ledger.settle(chunkId);
      if (!kind) return false;
      afterSettled(kind);
      return true;
    },
    interrupt: (reason) =>
      interruptTalk({ run, ports, stream, queue, cues, feed, ledger, writer }, reason),
    stop() {
      if (run.stopped) return;
      run.stopped = true;
      cues.clear();
      if (run.settleTimer) clearTimeout(run.settleTimer);
      unsubscribe();
      queue.abort();
      stream.end("stopped");
      ports.store.setState((prev) => (prev.talk ? { ...prev, talk: null } : prev));
    }
  };
  return session;
}
