/**
 * Dictation on Tauri: record from the chosen microphone with the talk-mode capture, hand the
 * whole recording to the runtime (`POST /api/speech/dictate`: VAD and whisper, language
 * detected) and give the text to whoever pressed the button. No talk session starts; the
 * runtime keeps nothing. The button toggles: first press records, the next stops and transcribes.
 * Swift twin: `VoiceService.toggleDictation` (the Mac recognizes on-device).
 */

import type { SpeechTransport } from "../../domain/speech-transport.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import {
  DICTATION_MAX_BYTES,
  DICTATION_MIN_BYTES,
  concatPcm,
  dictationAvailabilityOf,
  failureOfDictation,
  termsRefused
} from "./dictation-support.js";
import type { DictationFailure, DictationState } from "./dictation-types.js";
import { MicrophoneError, type MicrophoneCapture, type MicrophoneOptions } from "./mic-capture.js";
import type { SpeechApi } from "./speech-api.js";
import type { SpeechRuntimePort } from "./speech-runtime.js";

export interface DictationDeps {
  port(): SpeechRuntimePort | null;
  transport(): SpeechTransport;
  startMicrophone(options: MicrophoneOptions): Promise<MicrophoneCapture>;
  captureSupported(): boolean;
  ensureTerms(api: SpeechApi, options?: { force?: boolean }): Promise<boolean>;
  /** Talk mode owns the microphone while it runs. */
  talkActive(): boolean;
  stopReadAloud(): void;
  /** Creates the audio context; called synchronously from the user's click. */
  prepareAudio(): void;
  inputDevice(): string | null;
  now(): number;
}

const INITIAL_STATE: DictationState = {
  stage: "idle",
  failure: null,
  availability: { kind: "unknown" },
  startedAt: null
};

export class DictationController {
  private state: DictationState = INITIAL_STATE;
  private readonly listeners = new Set<() => void>();
  /** Bumped by every start, cancel and finish: an await that wakes under another value belongs to a dictation that is gone. */
  private generation = 0;
  private mic: MicrophoneCapture | null = null;
  private chunks: Uint8Array[] = [];
  private bytes = 0;
  private deliver: ((text: string) => void) | null = null;
  private connectionId: string | null = null;

  constructor(private readonly deps: DictationDeps) {}

  getState(): DictationState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private set(patch: Partial<DictationState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  /** Reads what the runtime can do (the composer's button enables itself from it). */
  async refreshAvailability(): Promise<void> {
    const port = this.deps.port();
    const status = port ? await port.api.status() : null;
    this.set({
      availability: dictationAvailabilityOf({
        shellAvailable: this.deps.transport().available,
        connected: port?.connectionId() != null,
        status: status?.ok ? status.value : null,
        captureSupported: this.deps.captureSupported()
      })
    });
  }

  /** The button: records, or stops and transcribes; `deliver` gets the text when it is ready. */
  async toggle(deliver: (text: string) => void): Promise<void> {
    switch (this.state.stage) {
      case "idle":
        return this.start(deliver);
      case "recording":
        return this.finish();
      case "starting":
        return this.cancel();
      case "transcribing":
        return;
    }
  }

  /** Drops what was recorded or is being transcribed; nothing is delivered and no failure is kept. */
  cancel(): void {
    if (this.state.stage === "idle") return;
    this.generation += 1;
    this.release();
    this.set({ stage: "idle", startedAt: null });
  }

  dismissFailure(): void {
    if (this.state.failure !== null) this.set({ failure: null });
  }

  private release(): void {
    this.mic?.stop();
    this.mic = null;
    this.chunks = [];
    this.bytes = 0;
    this.deliver = null;
  }

  private fail(failure: DictationFailure | null): void {
    this.release();
    this.set({ stage: "idle", startedAt: null, failure });
  }

  private async start(deliver: (text: string) => void): Promise<void> {
    if (this.deps.talkActive()) return;
    const generation = ++this.generation;
    this.set({ stage: "starting", failure: null, startedAt: null });
    this.deps.stopReadAloud();
    this.deps.prepareAudio();
    const current = (): boolean => this.generation === generation;
    try {
      await this.bringUp(deliver, current);
    } catch (error) {
      if (current()) this.fail({ kind: "failed", message: unknownErrorMessage(error) });
    }
  }

  private async bringUp(deliver: (text: string) => void, current: () => boolean): Promise<void> {
    const port = this.deps.port();
    const connectionId = port?.connectionId() ?? null;
    if (!port || !this.deps.transport().available) return this.fail({ kind: "unavailable" });
    if (!connectionId) return this.fail({ kind: "no-chat" });
    const status = await port.api.status();
    if (!current()) return;
    if (!status.ok) return this.fail({ kind: "failed", message: status.message });
    if (!status.value.dictationAvailable) return this.fail({ kind: "unavailable" });
    // The user closing the dialog is a choice, not a failure.
    if (!(await this.deps.ensureTerms(port.api))) return current() ? this.fail(null) : undefined;
    if (!current()) return;
    const options: MicrophoneOptions = {
      deviceId: this.deps.inputDevice() ?? undefined,
      onPcm: (pcm) => this.collect(pcm),
      onEnded: () => void this.finish()
    };
    let mic: MicrophoneCapture;
    try {
      mic = await this.deps.startMicrophone(options);
    } catch (error) {
      if (!current()) return;
      const reason = error instanceof MicrophoneError ? error.failure : "start-failed";
      return this.fail({ kind: "microphone", reason });
    }
    if (!current()) return mic.stop();
    this.mic = mic;
    this.connectionId = connectionId;
    this.deliver = deliver;
    this.set({ stage: "recording", startedAt: this.deps.now() });
  }

  private collect(pcm: Uint8Array): void {
    if (this.state.stage !== "recording") return;
    if (this.bytes + pcm.length > DICTATION_MAX_BYTES) return void this.finish();
    this.chunks.push(pcm);
    this.bytes += pcm.length;
  }

  /** Stops the capture and sends what it holds. */
  private async finish(): Promise<void> {
    if (this.state.stage !== "recording") return;
    const generation = ++this.generation;
    const { connectionId, deliver } = this;
    const recording = concatPcm(this.chunks, this.bytes);
    this.release();
    if (connectionId === null || deliver === null || recording.length < DICTATION_MIN_BYTES) {
      return this.fail({ kind: "no-speech" });
    }
    this.set({ stage: "transcribing", startedAt: null });
    const current = (): boolean => this.generation === generation;
    let answer = await this.deps.transport().dictate(connectionId, recording);
    if (!current()) return;
    if (!answer.ok && termsRefused(answer.failure)) {
      const port = this.deps.port();
      if (port && (await this.deps.ensureTerms(port.api, { force: true }))) {
        if (!current()) return;
        answer = await this.deps.transport().dictate(connectionId, recording);
        if (!current()) return;
      } else {
        return current() ? this.fail(null) : undefined;
      }
    }
    if (!answer.ok) return this.fail(failureOfDictation(answer.failure));
    const text = answer.text.trim();
    if (text === "") return this.fail({ kind: "no-speech" });
    this.set({ stage: "idle", failure: null });
    deliver(text);
  }
}
