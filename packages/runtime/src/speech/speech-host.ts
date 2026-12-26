/**
 * The runtime's speech host: one synthesizer, the open streams and the talk
 * sessions of its conversations. A conversation's talk session is looked up by
 * its id here (a per-runtime instance, never module state) and ends with the
 * conversation or `talkStop`.
 */

import { whisperAvailable, whisperTranscribeWav } from "./transcribe-whisper.js";
import { dictate } from "./dictation.js";
import { createSpeechPlaybackQueue, type SpeechOutputMode } from "./speech-playback-queue.js";
import { createSpeechChunker } from "./speech-chunker.js";
import { resolveSpeechModelDir } from "./speech-model-paths.js";
import { createSpeechStreamRegistry, type SpeechStreamRegistry } from "./speech-stream-registry.js";
import { createSpeechSynthesizer } from "./speech-synthesizer.js";
import { SPEECH_ENGINE_IDS, type SpeechSynthesizer } from "./speech-types.js";
import {
  createTalkListener,
  type HeardUtterance,
  type TalkListener
} from "./talk/talk-listener.js";
import { createTalkSession } from "./talk/talk-session.js";
import type { TalkSession, TalkSessionPorts, TalkStartOptions } from "./talk/talk-types.js";
import { createVad, type VadOutcome } from "./talk/talk-vad.js";

export interface SpeechHostOptions {
  synthesizer?: SpeechSynthesizer;
  streams?: SpeechStreamRegistry;
  /** Test seam: the voice-activity detector of a talk session's audio route. */
  createVad?: () => Promise<VadOutcome>;
  /** Test seam: speech to text for one utterance (WAV bytes) with the language heard. */
  transcribe?: (wav: Buffer) => Promise<HeardUtterance>;
}

export interface ReadAloudRequest {
  sessionId: string;
  text: string;
  lang?: string | undefined;
  voiceId?: string | undefined;
  speed?: number | undefined;
  messageId?: string | undefined;
  output?: SpeechOutputMode;
}

export interface SpeechHost {
  readonly synthesizer: SpeechSynthesizer;
  readonly streams: SpeechStreamRegistry;
  /** Opens a read-aloud stream for one message and starts producing into it. */
  readAloud(request: ReadAloudRequest): { streamId: string };
  talk(sessionId: string): TalkSession | undefined;
  /** Starts (or restarts) the conversation's talk session. */
  startTalk(ports: TalkSessionPorts, options: TalkStartOptions): TalkSession;
  stopTalk(sessionId: string): void;
  /** PCM s16le 16 kHz from a client without on-device recognition. */
  feedAudio(sessionId: string, pcm: Buffer): Promise<{ accepted: boolean; reason?: string }>;
  /** One recorded utterance (PCM s16le 16 kHz) to text, outside any talk session. */
  dictate(pcm: Buffer): Promise<HeardUtterance>;
  /** Whether the runtime can recognize speech itself (VAD model and whisper). */
  recognitionAvailable(): boolean;
  /** Whether `dictate` can transcribe: whisper alone, the detector only trims silence. */
  dictationAvailable(): boolean;
  dispose(): Promise<void>;
}

/** whisper detects the spoken language itself; forcing one makes it mishear or translate others. */
async function whisperText(wav: Buffer): Promise<HeardUtterance> {
  const result = await whisperTranscribeWav(wav);
  const text = result.segments.map((segment) => segment.text).join(" ");
  return result.locale && result.locale !== "auto" ? { text, locale: result.locale } : { text };
}

function startReadAloud(
  request: ReadAloudRequest,
  streams: SpeechStreamRegistry,
  synthesizer: SpeechSynthesizer
): { streamId: string } {
  const stream = streams.open({ sessionId: request.sessionId, kind: "read_aloud" });
  const queue = createSpeechPlaybackQueue({
    stream,
    synthesizer,
    output: request.output ?? "audio",
    voice: () => ({ voiceId: request.voiceId, speed: request.speed }),
    lang: () => request.lang
  });
  stream.signal.addEventListener("abort", () => queue.abort(), { once: true });
  const chunker = createSpeechChunker();
  const chunks = [...chunker.push(request.text), ...chunker.flush()];
  chunks.forEach((chunk, ordinal) =>
    queue.enqueue({
      chunkId: `r.${ordinal}`,
      text: chunk.text,
      start: chunk.start,
      end: chunk.end,
      messageId: request.messageId
    })
  );
  void queue.settled().then((end) => stream.end(end));
  return { streamId: stream.id };
}

export function createSpeechHost(options: SpeechHostOptions = {}): SpeechHost {
  const synthesizer = options.synthesizer ?? createSpeechSynthesizer();
  const streams = options.streams ?? createSpeechStreamRegistry();
  const makeVad = options.createVad ?? (() => createVad());
  const transcribe = options.transcribe ?? whisperText;
  const talks = new Map<
    string,
    { session: TalkSession; listener?: Promise<TalkListener | null> }
  >();

  function listenerOf(sessionId: string): Promise<TalkListener | null> | undefined {
    const entry = talks.get(sessionId);
    if (!entry) return undefined;
    entry.listener ??= makeVad().then((outcome) =>
      outcome.status === "ready"
        ? createTalkListener({ session: entry.session, vad: outcome.vad, transcribe })
        : null
    );
    return entry.listener;
  }

  function stopTalk(sessionId: string): void {
    const entry = talks.get(sessionId);
    if (!entry) return;
    talks.delete(sessionId);
    entry.session.stop();
    void entry.listener?.then((listener) => listener?.stop());
  }

  return {
    synthesizer,
    streams,
    readAloud: (request) => startReadAloud(request, streams, synthesizer),
    talk: (sessionId) => talks.get(sessionId)?.session,
    startTalk(ports, startOptions) {
      stopTalk(ports.sessionId);
      // The first answer should not wait for the voices to load.
      for (const engine of SPEECH_ENGINE_IDS) void synthesizer.prewarm(engine);
      const session = createTalkSession(ports, startOptions);
      talks.set(ports.sessionId, { session });
      // A cancelled stream (client gone, never attached, too far behind) ends its session.
      streams.get(session.streamId)?.signal.addEventListener(
        "abort",
        () => {
          if (talks.get(ports.sessionId)?.session === session) stopTalk(ports.sessionId);
        },
        { once: true }
      );
      return session;
    },
    stopTalk,
    async feedAudio(sessionId, pcm) {
      const pending = listenerOf(sessionId);
      if (!pending) return { accepted: false, reason: "no talk session" };
      const listener = await pending;
      if (!listener) return { accepted: false, reason: "recognition_unavailable" };
      listener.feed(pcm);
      return { accepted: true };
    },
    dictate: (pcm) => dictate(pcm, { createVad: makeVad, transcribe }),
    recognitionAvailable: () => whisperAvailable() && resolveSpeechModelDir("vad") !== null,
    dictationAvailable: whisperAvailable,
    async dispose() {
      for (const sessionId of [...talks.keys()]) stopTalk(sessionId);
      await synthesizer.dispose();
    }
  };
}
