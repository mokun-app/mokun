/**
 * What the speech plane needs from the native shell, as a port: the stream's raw bytes and the
 * microphone upload. The Tauri adapter is `infrastructure/tauri/speech-bridge.ts`; tests and
 * the browser build bring their own. The webview cannot reach the runtime's HTTP routes (the
 * token and the CSP `connect-src` live in Rust), so both go through the shell.
 */

import { isRecord } from "./is-record.js";
import { unknownErrorMessage } from "./unknown-error.js";

/** What a failed stream read tells (`speech_stream_open`'s `SpeechBridgeFailure`). */
export type StreamFailure =
  | { kind: "status"; status: number }
  | { kind: "network" }
  | { kind: "invalid" }
  | { kind: "closed" };

export type SpeechTransportFailure = StreamFailure & { message: string };

/** How a stream read ended: the runtime ended the body, the caller cancelled, or it failed. */
export type SpeechStreamResult =
  | { outcome: "ended" }
  | { outcome: "cancelled" }
  | { outcome: "failed"; failure: SpeechTransportFailure };

export interface SpeechStreamHandle {
  /** Settles once the body ended, the read was cancelled, or it failed; never rejects. */
  finished: Promise<SpeechStreamResult>;
  /** Drops the reader: the runtime learns the client left. */
  cancel(): void;
}

export interface TalkAudioAnswer {
  accepted: boolean;
  reason?: string;
}

/** What `POST /api/speech/dictate` answered: the text heard and the language it detected. */
export type DictationResult =
  | { ok: true; text: string; locale?: string }
  | { ok: false; failure: SpeechTransportFailure };

export interface SpeechTransport {
  /** Whether the shell can carry speech at all (false in a plain browser). */
  readonly available: boolean;
  /** Opens `GET /api/speech/stream/<streamId>`; `onBytes` gets the body in order, as it arrives. */
  openStream(
    connectionId: string,
    streamId: string,
    onBytes: (bytes: Uint8Array) => void
  ): SpeechStreamHandle;
  /** One slice of microphone PCM (s16le, mono, 16 kHz, at most 64 KiB). */
  postAudio(connectionId: string, sessionId: string, pcm: Uint8Array): Promise<TalkAudioAnswer>;
  /** One whole recording (s16le, mono, 16 kHz, at most 4 MiB) to its text; never rejects. */
  dictate(connectionId: string, pcm: Uint8Array): Promise<DictationResult>;
  /** The microphones the shell captures itself (Linux: PipeWire); null where the webview captures. */
  listMicrophones(): Promise<NativeMicrophoneDevice[] | null>;
  /**
   * Captures `deviceId` (an id `listMicrophones` gave; none = the system default) in the shell:
   * 16 kHz mono float samples to `onSamples`, `onEnded` when the device stops on its own. Null
   * where the shell has no capture, so the webview's is used.
   */
  openMicrophone(
    deviceId: string | undefined,
    onSamples: (samples: Float32Array) => void,
    onEnded: () => void
  ): Promise<NativeMicrophone | null>;
}

export interface NativeMicrophoneDevice {
  id: string;
  label: string;
}

export interface NativeMicrophone {
  stop(): void;
}

/** Reads what a bridge command rejected with (`SpeechBridgeFailure` in `speech_bridge.rs`). */
export function readTransportFailure(error: unknown): SpeechTransportFailure {
  if (isRecord(error)) {
    const message = typeof error.message === "string" ? error.message : "";
    switch (error.kind) {
      case "status":
        return {
          kind: "status",
          status: typeof error.status === "number" ? error.status : 0,
          message
        };
      case "invalid":
        return { kind: "invalid", message };
      case "closed":
        return { kind: "closed", message };
      case "network":
        return { kind: "network", message };
    }
  }
  return { kind: "network", message: unknownErrorMessage(error) };
}

/** A transport for a build without the native shell: nothing opens, nothing posts. */
export const unavailableSpeechTransport: SpeechTransport = {
  available: false,
  openStream() {
    const failure: SpeechTransportFailure = { kind: "invalid", message: "speech is not available" };
    return {
      finished: Promise.resolve({ outcome: "failed", failure }),
      cancel() {}
    };
  },
  async postAudio() {
    return { accepted: false, reason: "speech is not available" };
  },
  async dictate() {
    return { ok: false, failure: { kind: "invalid", message: "speech is not available" } };
  },
  async listMicrophones() {
    return null;
  },
  async openMicrophone() {
    return null;
  }
};
