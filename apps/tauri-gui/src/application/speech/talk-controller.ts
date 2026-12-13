/**
 * Talk mode on Tauri: the runtime owns the conversation (recognition by its VAD + whisper,
 * the turn, the being's phase in the chat's `talk` state); this controller owns the audio — the
 * microphone going up, the answer coming down — and the heard-so-far mark. One session at a
 * time, bound to the chat it started in; it ends when another chat is shown, when the view
 * calls `stop()` (see `useEndTalkOnUnmount`), or when the runtime ends it. Swift twin:
 * `TalkModeController` (+Audio / +Listening / +Stream).
 *
 * For the talk screen (read through `use-talk-mode.ts`):
 * - `getState()` / `subscribe()`: stage, mute, failure, notice, caption, availability.
 * - `levels()`: input and output loudness 0..1, read at animation rate (not in the state).
 * - `start() / stop() / toggleMute() / interrupt() / submitText()`: the user's actions.
 * - The being's phase is the runtime's (`talkBeingPhase`); the consent dialog is
 *   `speech-consent.ts`.
 */

import { unknownErrorMessage } from "../../domain/unknown-error.js";
import type { SpeechTransport } from "../../domain/speech-transport.js";
import type { SpeechFrame } from "./speech-frames.js";
import type { SpeechApi } from "./speech-api.js";
import { MicrophoneError, type MicrophoneCapture, type MicrophoneOptions } from "./mic-capture.js";
import { ECHO_TAIL_MS, microphoneHold } from "./speech-echo-policy.js";
import type { SpeechPlayerEvents } from "./speech-player.js";
import { readSpeechStream, type SpeechStreamReader } from "./speech-stream-reader.js";
import { createTalkCaptionTracker, EMPTY_CAPTION } from "./talk-caption.js";
import type { SpeechRuntimePort } from "./speech-runtime.js";
import { endNoticeOf } from "./talk-stream-policy.js";
import { availabilityOf, failureOfRefusal } from "./talk-support.js";
import type { TalkFailure, TalkModeState, TalkSubmitResult } from "./talk-types.js";

/** What the controller needs of the player (`SpeechPlayer`; a fake in tests). */
export interface TalkPlayer {
  enqueue(frame: Extract<SpeechFrame, { kind: "audio" }>): void;
  stop(): void;
  flush(): void;
  level(): number;
  isPlaying(): boolean;
  dispose(): void;
}

export interface TalkDeps {
  port(): SpeechRuntimePort | null;
  transport(): SpeechTransport;
  startMicrophone(options: MicrophoneOptions): Promise<MicrophoneCapture>;
  captureSupported(): boolean;
  createPlayer(events: SpeechPlayerEvents): TalkPlayer;
  watchDevices(onChange: () => void): () => void;
  ensureTerms(api: SpeechApi, options?: { force?: boolean }): Promise<boolean>;
  stopReadAloud(): void;
  /** Creates the audio context; called synchronously from the user's click. */
  prepareAudio(): void;
  /** The recognizer's default language (BCP-47). */
  locale(): string;
  inputDevice(): string | null;
  newId(): string;
  now(): number;
  sleep(ms: number): Promise<void>;
  setTimer(run: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
}

/** Pause between a device change and rebuilding the capture: the system settles several events at once. @provenance design */
const DEVICE_CHANGE_SETTLE_MS = 400;
/** Uploads waiting behind a slow network before new batches are dropped (about 1.2 s of audio). @provenance design */
const MAX_QUEUED_UPLOADS = 6;
/** A turn sent once more after a transport failure (same `clientMessageId`: admitted once). @provenance design */
const SUBMIT_RETRY_MS = 500;

const INITIAL_STATE: TalkModeState = {
  stage: "off",
  muted: false,
  failure: null,
  notice: null,
  availability: { kind: "unknown" },
  sessionId: null,
  streamId: null,
  locale: "",
  halfDuplex: false,
  microphoneHold: "none",
  playing: false,
  caption: EMPTY_CAPTION,
  speech: null
};

export class TalkController {
  private state: TalkModeState = INITIAL_STATE;
  private readonly listeners = new Set<() => void>();
  private readonly tracker = createTalkCaptionTracker();
  /** Bumped by every start and teardown: an await that wakes under another value belongs to a session that is gone. */
  private generation = 0;
  private port: SpeechRuntimePort | null = null;
  private connectionId: string | null = null;
  private sessionOpened = false;
  private mic: MicrophoneCapture | null = null;
  private player: TalkPlayer | null = null;
  private reader: SpeechStreamReader | null = null;
  private unwatchPort: (() => void) | null = null;
  private unwatchDevices: (() => void) | null = null;
  private deviceTimer: unknown = null;
  private gateTimer: unknown = null;
  private lastPlaybackEnd = Number.NEGATIVE_INFINITY;
  private uploads: Promise<void> = Promise.resolve();
  private queuedUploads = 0;
  private restartingMic = false;
  private preferredInput: string | null | undefined;

  constructor(private readonly deps: TalkDeps) {}

  getState(): TalkModeState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Input loudness while no answer plays, the answer's loudness while it does: what the being draws. */
  levels(): { input: number; output: number } {
    return { input: this.mic?.level() ?? 0, output: this.player?.level() ?? 0 };
  }

  private set(patch: Partial<TalkModeState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  private syncCaption(): void {
    const caption = this.tracker.caption();
    if (caption !== this.state.caption) this.set({ caption });
  }

  /** Reads what the voices can do (the composer's button enables itself from it). */
  async refreshAvailability(): Promise<void> {
    const port = this.deps.port();
    const status = port ? await port.api.status() : null;
    this.set({
      availability: availabilityOf({
        shellAvailable: this.deps.transport().available,
        connected: port?.connectionId() != null,
        status: status?.ok ? status.value : null,
        captureSupported: this.deps.captureSupported()
      }),
      speech: status?.ok ? status.value : this.state.speech
    });
  }

  async start(options: { locale?: string } = {}): Promise<void> {
    if (this.state.stage !== "off") return;
    const generation = ++this.generation;
    this.tracker.reset();
    this.set({
      ...INITIAL_STATE,
      stage: "starting",
      availability: this.state.availability,
      speech: this.state.speech,
      locale: options.locale ?? this.deps.locale()
    });
    this.deps.stopReadAloud();
    this.deps.prepareAudio();
    const current = (): boolean => this.generation === generation;
    try {
      await this.bringUp(options.locale ?? this.deps.locale(), current);
    } catch (error) {
      if (current()) this.fail({ kind: "start-failed", message: unknownErrorMessage(error) });
    }
  }

  private async bringUp(locale: string, current: () => boolean): Promise<void> {
    const port = this.deps.port();
    const connectionId = port?.connectionId() ?? null;
    const sessionId = port?.focusedSessionId() ?? null;
    if (!port || !this.deps.transport().available) return this.fail({ kind: "speech-unavailable" });
    if (!connectionId || !sessionId) return this.fail({ kind: "no-chat" });
    const status = await port.api.status();
    if (!current()) return;
    if (!status.ok) return this.fail({ kind: "start-failed", message: status.message });
    this.set({ speech: status.value });
    if (!status.value.canSpeak) return this.fail({ kind: "speech-unavailable" });
    if (!status.value.recognitionAvailable) return this.fail({ kind: "recognition-unavailable" });
    // The user closing the dialog is a choice, not a failure.
    if (!(await this.deps.ensureTerms(port.api))) return current() ? this.fail(null) : undefined;
    if (!current()) return;
    this.port = port;
    this.connectionId = connectionId;
    const mic = await this.openMicrophone(current);
    if (mic === null) return;
    this.player = this.deps.createPlayer({
      onChunkPlayed: (chunkId) => this.chunkPlayed(chunkId),
      onPlayingChange: (playing) => this.playingChanged(playing)
    });
    this.set({ sessionId, halfDuplex: !mic.echoCancelling });
    if (!mic.echoCancelling) this.set({ notice: { kind: "half-duplex" } });
    let opened = await port.api.talkStart({ sessionId, locale });
    if (!opened.ok && opened.refusal?.code === "terms_required") {
      if (!(await this.deps.ensureTerms(port.api, { force: true }))) {
        return current() ? this.fail(null) : undefined;
      }
      if (!current()) return;
      opened = await port.api.talkStart({ sessionId, locale });
    }
    if (!opened.ok) {
      if (!current()) return;
      const refusal = opened.refusal;
      return this.fail(
        refusal
          ? failureOfRefusal(refusal.code, refusal.message)
          : { kind: "start-failed", message: opened.message }
      );
    }
    // Stopped while the runtime was opening the session: close what it opened.
    if (!current()) {
      void port.api.talkStop(sessionId);
      return;
    }
    this.sessionOpened = true;
    this.set({ stage: "running", streamId: opened.value.streamId });
    this.beginSession(opened.value.streamId, connectionId);
  }

  private async openMicrophone(current: () => boolean): Promise<MicrophoneCapture | null> {
    try {
      const mic = await this.deps.startMicrophone(this.microphoneOptions());
      if (!current()) {
        mic.stop();
        return null;
      }
      this.mic = mic;
      return mic;
    } catch (error) {
      if (!current()) return null;
      const reason = error instanceof MicrophoneError ? error.failure : "start-failed";
      this.fail({ kind: "microphone", reason });
      return null;
    }
  }

  private microphoneOptions(): MicrophoneOptions {
    return {
      deviceId:
        (this.preferredInput === undefined ? this.deps.inputDevice() : this.preferredInput) ??
        undefined,
      onPcm: (pcm) => this.upload(pcm),
      onEnded: () => void this.restartMicrophone()
    };
  }

  private beginSession(streamId: string, connectionId: string): void {
    this.unwatchPort = this.port?.subscribe(() => this.portChanged()) ?? null;
    this.unwatchDevices = this.deps.watchDevices(() => this.deviceChanged());
    this.reader = readSpeechStream({
      transport: this.deps.transport(),
      connectionId,
      streamId,
      reconnect: true,
      onFrame: (frame) => this.received(frame),
      sleep: (ms) => this.deps.sleep(ms),
      now: () => this.deps.now()
    });
    const generation = this.generation;
    void this.reader.finished.then((ending) => {
      if (this.generation !== generation) return;
      if (ending.kind === "end") {
        const notice = endNoticeOf(ending.reason);
        this.sessionOpened = false;
        this.fail(notice === null ? null : { kind: "ended", notice });
      } else if (ending.kind === "lost") {
        this.fail({ kind: "connection-lost" });
      }
    });
    this.refreshGate();
  }

  // --- the answer coming down ---

  private received(frame: SpeechFrame): void {
    if (frame.kind === "interrupt") {
      this.player?.stop();
      this.tracker.interruptedByRuntime();
      this.syncCaption();
    } else if (frame.kind === "audio") {
      if (!this.tracker.received(frame)) return;
      this.syncCaption();
      this.player?.enqueue(frame);
    }
  }

  private chunkPlayed(chunkId: string): void {
    this.tracker.played(chunkId);
    this.syncCaption();
    const sessionId = this.state.sessionId;
    if (this.port && sessionId) void this.port.api.talkPlayback(sessionId, chunkId);
  }

  private playingChanged(playing: boolean): void {
    if (!playing) {
      this.lastPlaybackEnd = this.deps.now();
      // The echo tail ends without any event: look again when it has.
      this.deps.clearTimer(this.gateTimer);
      this.gateTimer = this.deps.setTimer(() => this.refreshGate(), ECHO_TAIL_MS + 20);
    }
    this.set({ playing });
    this.refreshGate();
  }

  // --- the microphone going up ---

  private runtimePhase() {
    const runtime = this.port?.talkState() ?? null;
    return runtime !== null && runtime.streamId === this.state.streamId ? runtime.phase : null;
  }

  private holdNow() {
    return microphoneHold({
      muted: this.state.muted,
      echoCancelling: !this.state.halfDuplex,
      phase: this.runtimePhase(),
      playing: this.player?.isPlaying() ?? false,
      sincePlaybackEnded: this.deps.now() - this.lastPlaybackEnd
    });
  }

  private refreshGate(): void {
    const hold = this.holdNow();
    this.mic?.setOpen(hold === "none");
    if (hold !== this.state.microphoneHold) this.set({ microphoneHold: hold });
  }

  /** One 16 kHz batch from the microphone: posted in order, dropped while the gate is closed or the network is behind. */
  private upload(pcm: Uint8Array): void {
    const port = this.port;
    const sessionId = this.state.sessionId;
    const connectionId = this.connectionId;
    if (this.state.stage !== "running" || !port || !sessionId || !connectionId) return;
    if (this.holdNow() !== "none") return;
    if (this.queuedUploads >= MAX_QUEUED_UPLOADS) return;
    this.queuedUploads += 1;
    const transport = this.deps.transport();
    this.uploads = this.uploads
      .then(() => transport.postAudio(connectionId, sessionId, pcm))
      .then(
        () => undefined,
        () => undefined
      )
      .finally(() => {
        this.queuedUploads -= 1;
      });
  }

  private portChanged(): void {
    if (this.state.stage === "off") return;
    // The talk ends with its chat: another chat on screen is not this conversation (no chat
    // on screen for a moment, while the connection restarts, is not a change).
    const shown = this.port?.focusedSessionId() ?? null;
    if (shown !== null && shown !== this.state.sessionId) {
      this.stop();
      return;
    }
    this.refreshGate();
  }

  private deviceChanged(): void {
    this.deps.clearTimer(this.deviceTimer);
    this.deviceTimer = this.deps.setTimer(
      () => void this.restartMicrophone(),
      DEVICE_CHANGE_SETTLE_MS
    );
  }

  /** The device went away or the system's default moved: capture again, so the echo decision is made for the new device. */
  private async restartMicrophone(): Promise<void> {
    if (this.state.stage !== "running" || this.restartingMic) return;
    this.restartingMic = true;
    const generation = this.generation;
    this.mic?.stop();
    this.mic = null;
    try {
      const mic = await this.deps.startMicrophone(this.microphoneOptions());
      if (this.generation !== generation) return mic.stop();
      this.mic = mic;
      this.set({
        halfDuplex: !mic.echoCancelling,
        notice: mic.echoCancelling ? null : { kind: "half-duplex" }
      });
      this.refreshGate();
    } catch (error) {
      if (this.generation !== generation) return;
      this.fail({
        kind: "microphone",
        reason: error instanceof MicrophoneError ? error.failure : "start-failed"
      });
    } finally {
      this.restartingMic = false;
    }
  }

  /** Captures from `deviceId` from now on (null = the system default); a running session restarts its capture. */
  async setInputDevice(deviceId: string | null): Promise<void> {
    this.preferredInput = deviceId;
    await this.restartMicrophone();
  }

  // --- the user's actions ---

  /** Beenden: the runtime ends the session, the audio comes down. */
  stop(): void {
    if (this.state.stage === "off") return;
    this.closeRuntimeSession();
    this.teardown();
  }

  toggleMute(): void {
    this.set({ muted: !this.state.muted });
    this.refreshGate();
  }

  /** Tap or Escape: stop speaking, stop the run, cut the transcript to what was heard. */
  interrupt(): void {
    const sessionId = this.state.sessionId;
    if (this.state.stage !== "running" || !this.port || !sessionId) return;
    this.tracker.interruptedByUser();
    this.player?.stop();
    this.syncCaption();
    void this.port.api.talkInterrupt(sessionId);
  }

  /** Type instead of speaking: the turn goes in as text; `queued` = it waits behind the answer still running. */
  async submitText(text: string): Promise<TalkSubmitResult> {
    const sessionId = this.state.sessionId;
    const body = text.trim();
    if (this.state.stage !== "running" || !this.port || !sessionId || body === "") {
      return { ok: false, message: "" };
    }
    const input = {
      sessionId,
      text: body,
      locale: this.state.locale,
      clientMessageId: this.deps.newId()
    };
    let result = await this.port.api.talkSubmit(input);
    // A transport failure leaves the outcome open: one retry, admitted once by its id.
    if (!result.ok && result.refusal === undefined) {
      await this.deps.sleep(SUBMIT_RETRY_MS);
      result = await this.port.api.talkSubmit(input);
    }
    if (!result.ok) {
      this.set({ notice: { kind: "submit-failed", message: result.message } });
      return { ok: false, message: result.message };
    }
    if (result.value.queued) {
      this.tracker.queuedBehindNewestTurn();
      this.syncCaption();
    }
    if (this.state.notice?.kind === "submit-failed") this.set({ notice: null });
    return { ok: true, queued: result.value.queued };
  }

  dismissFailure(): void {
    if (this.state.failure !== null) this.set({ failure: null });
  }

  dismissNotice(): void {
    if (this.state.notice?.kind === "submit-failed") this.set({ notice: null });
  }

  /** `null` = the automatic voice; the speed and every other setting stay as stored. */
  async selectVoice(voiceId: string | null): Promise<void> {
    const speech = this.state.speech;
    const port = this.port ?? this.deps.port();
    if (!port || !speech) return;
    this.set({ speech: { ...speech, settings: { ...speech.settings, voiceId } } });
    await port.api.setPreferences({ voiceId, speed: speech.settings.speed });
  }

  async selectSpeed(speed: number): Promise<void> {
    const speech = this.state.speech;
    const port = this.port ?? this.deps.port();
    if (!port || !speech) return;
    this.set({ speech: { ...speech, settings: { ...speech.settings, speed } } });
    await port.api.setPreferences({ voiceId: speech.settings.voiceId, speed });
  }

  // --- the end of a session ---

  /** The session cannot go on: audio down, runtime session closed, `failure` kept for the composer. */
  private fail(failure: TalkFailure | null): void {
    if (this.state.stage === "off") return;
    this.closeRuntimeSession();
    this.teardown();
    this.set({ failure });
  }

  /** Closes the runtime's talk session, when this client opened one. Idempotent. */
  private closeRuntimeSession(): void {
    const sessionId = this.state.sessionId;
    if (!this.sessionOpened || !this.port || !sessionId) return;
    this.sessionOpened = false;
    void this.port.api.talkStop(sessionId);
  }

  private teardown(): void {
    this.generation += 1;
    this.reader?.cancel();
    this.reader = null;
    this.mic?.stop();
    this.mic = null;
    this.player?.dispose();
    this.player = null;
    this.unwatchPort?.();
    this.unwatchPort = null;
    this.unwatchDevices?.();
    this.unwatchDevices = null;
    this.deps.clearTimer(this.deviceTimer);
    this.deps.clearTimer(this.gateTimer);
    this.tracker.reset();
    this.uploads = Promise.resolve();
    this.queuedUploads = 0;
    this.restartingMic = false;
    this.lastPlaybackEnd = Number.NEGATIVE_INFINITY;
    this.port = null;
    this.connectionId = null;
    this.set({
      stage: "off",
      muted: false,
      notice: null,
      sessionId: null,
      streamId: null,
      halfDuplex: false,
      microphoneHold: "none",
      playing: false,
      caption: EMPTY_CAPTION
    });
  }
}
