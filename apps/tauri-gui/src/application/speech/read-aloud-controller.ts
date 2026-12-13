/**
 * Read-aloud on every platform: one message's text goes to the runtime's `speechSynthesize`,
 * the audio stream comes back through the shell and plays on the shared context. One message
 * at a time — toggling the same message stops it, another replaces it; it is chat-scoped, so
 * it stops when another chat is shown (the runtime cancels a read-aloud stream when its
 * reader leaves). The language is left to the engine (it infers it from the text). Swift twin:
 * `VoiceService+ReadAloud`.
 */

import type { SpeechTransport } from "../../domain/speech-transport.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import type { SpeechApi } from "./speech-api.js";
import type { SpeechFrame } from "./speech-frames.js";
import type { SpeechPlayerEvents } from "./speech-player.js";
import type { SpeechRuntimePort } from "./speech-runtime.js";
import { readSpeechStream, type SpeechStreamReader } from "./speech-stream-reader.js";
import { failureOfRefusal } from "./talk-support.js";

/** What read-aloud needs of the player (`SpeechPlayer`; a fake in tests). */
export interface ReadAloudPlayer {
  enqueue(frame: Extract<SpeechFrame, { kind: "audio" }>): void;
  stop(): void;
  flush(): void;
  waitUntilSilent(): Promise<void>;
  dispose(): void;
}

export interface ReadAloudDeps {
  port(): SpeechRuntimePort | null;
  transport(): SpeechTransport;
  createPlayer(events: SpeechPlayerEvents): ReadAloudPlayer;
  ensureTerms(api: SpeechApi, options?: { force?: boolean }): Promise<boolean>;
  /** Creates the audio context; called synchronously from the user's click. */
  prepareAudio(): void;
  /** Talk mode is running: its answers own the speakers. */
  talkActive(): boolean;
}

/** Why a read-aloud did not play; kept until dismissed or the next one starts. A declined consent has none. */
export type ReadAloudFailure =
  | { kind: "unavailable" }
  | { kind: "too-many-streams" }
  | { kind: "connection-lost" }
  | { kind: "failed"; message: string };

export class ReadAloudController {
  private speaking: string | null = null;
  private failure: ReadAloudFailure | null = null;
  private generation = 0;
  private streamId: string | null = null;
  private reader: SpeechStreamReader | null = null;
  private player: ReadAloudPlayer | null = null;
  private port: SpeechRuntimePort | null = null;
  private sessionId: string | null = null;
  private unwatch: (() => void) | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly deps: ReadAloudDeps) {}

  speakingMessageId(): string | null {
    return this.speaking;
  }

  currentFailure(): ReadAloudFailure | null {
    return this.failure;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }

  dismissFailure(): void {
    if (this.failure === null) return;
    this.failure = null;
    this.changed();
  }

  /**
   * Starts reading `messageId`, or stops it when it is the one being read. Returns whether
   * speech is now active for that message (false: stopped, empty, or no speech here).
   */
  toggle(messageId: string, text: string): boolean {
    if (this.speaking === messageId) {
      this.stop();
      return false;
    }
    this.stop();
    this.failure = null;
    const port = this.deps.port();
    const sessionId = port?.focusedSessionId() ?? null;
    if (text.trim() === "" || this.deps.talkActive()) return false;
    if (!port || !sessionId || !this.deps.transport().available) {
      this.failure = { kind: "unavailable" };
      this.changed();
      return false;
    }
    this.deps.prepareAudio();
    this.speaking = messageId;
    this.port = port;
    this.sessionId = sessionId;
    this.unwatch = port.subscribe(() => this.portChanged());
    const generation = ++this.generation;
    this.changed();
    void this.run(generation, messageId, text.trim(), port, sessionId);
    return true;
  }

  stop(): void {
    this.generation += 1;
    this.reader?.cancel();
    this.reader = null;
    this.player?.dispose();
    this.player = null;
    this.unwatch?.();
    this.unwatch = null;
    const streamId = this.streamId;
    this.streamId = null;
    if (streamId !== null) void this.port?.api.cancel(streamId);
    this.port = null;
    this.sessionId = null;
    if (this.speaking !== null) {
      this.speaking = null;
      this.changed();
    }
  }

  /** Read-aloud belongs to the chat it started in: another chat on screen ends it. */
  private portChanged(): void {
    const shown = this.port?.focusedSessionId() ?? null;
    if (shown !== null && shown !== this.sessionId) this.stop();
  }

  private async run(
    generation: number,
    messageId: string,
    text: string,
    port: SpeechRuntimePort,
    sessionId: string
  ): Promise<void> {
    const current = (): boolean => this.generation === generation;
    try {
      if (!(await this.deps.ensureTerms(port.api)) || !current())
        return this.endUnlessStopped(generation);
      let opened = await port.api.synthesize({ sessionId, text, messageId });
      if (!opened.ok && opened.refusal?.code === "terms_required") {
        if (!(await this.deps.ensureTerms(port.api, { force: true })) || !current()) {
          return this.endUnlessStopped(generation);
        }
        opened = await port.api.synthesize({ sessionId, text, messageId });
      }
      if (!opened.ok) {
        if (!current()) return;
        const refusal = opened.refusal;
        return this.failWith(
          generation,
          refusal
            ? readAloudFailure(refusal.code, refusal.message)
            : { kind: "failed", message: opened.message }
        );
      }
      const { streamId } = opened.value;
      if (!current()) {
        void port.api.cancel(streamId);
        return;
      }
      this.streamId = streamId;
      await this.play(generation, port, streamId);
    } catch (error) {
      this.failWith(generation, { kind: "failed", message: unknownErrorMessage(error) });
    }
  }

  private async play(generation: number, port: SpeechRuntimePort, streamId: string): Promise<void> {
    const connectionId = port.connectionId();
    if (connectionId === null) return this.failWith(generation, { kind: "unavailable" });
    const player = this.deps.createPlayer({ onChunkPlayed: () => {} });
    this.player = player;
    const reader = readSpeechStream({
      transport: this.deps.transport(),
      connectionId,
      streamId,
      reconnect: false,
      onFrame: (frame) => {
        if (frame.kind === "audio") player.enqueue(frame);
        else if (frame.kind === "interrupt") player.stop();
      }
    });
    this.reader = reader;
    const ending = await reader.finished;
    if (this.generation !== generation) return;
    if (ending.kind === "lost") return this.failWith(generation, { kind: "connection-lost" });
    // The stream is over; what was queued still plays out.
    player.flush();
    await player.waitUntilSilent();
    if (this.generation === generation) this.stop();
  }

  private endUnlessStopped(generation: number): void {
    if (this.generation === generation) this.stop();
  }

  private failWith(generation: number, failure: ReadAloudFailure): void {
    if (this.generation !== generation) return;
    this.stop();
    this.failure = failure;
    this.changed();
  }
}

function readAloudFailure(
  code: Parameters<typeof failureOfRefusal>[0],
  message: string
): ReadAloudFailure {
  const failure = failureOfRefusal(code, message);
  if (failure.kind === "speech-unavailable") return { kind: "unavailable" };
  if (failure.kind === "too-many-streams") return { kind: "too-many-streams" };
  return { kind: "failed", message };
}
