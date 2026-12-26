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
import { createSegmentFeed, type SegmentFeed } from "./talk-segment-feed.js";
import { interruptTalk } from "./talk-barge-in.js";
import { afterSettled, followTalk, speakCue, submitToTurn, type TalkTurn } from "./talk-turn.js";
import { createTalkRun } from "./talk-run.js";
import { createTalkStateWriter } from "./talk-state-writer.js";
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
      if (kind) afterSettled(turn, kind);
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
  const { current, patch } = writer;

  const cues = createTurnCues(
    () => run.locale,
    () => !run.muted && !run.stopped && !run.turnDone,
    (chunkId, text) => speakCue(turn, chunkId, text)
  );
  const turn: TalkTurn = { run, queue, cues, feed, ledger, writer };

  const unsubscribe = followTalk(turn, ports, startedAt);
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
      return submitToTurn(turn, ports, trimmed, submitLocale, clientMessageId);
    },
    played(chunkId) {
      traceSpeechChunk("played", chunkId);
      const kind = run.stopped ? null : ledger.settle(chunkId);
      if (!kind) return false;
      afterSettled(turn, kind);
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
