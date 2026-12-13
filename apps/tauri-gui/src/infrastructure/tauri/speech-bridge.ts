/**
 * The native speech bridge (`src-tauri/src/speech_bridge.rs`): the runtime's speech stream
 * forwarded over an ordered `Channel` as raw bytes (an `ArrayBuffer`, not a JSON number
 * array), microphone PCM (a slice for talk mode, a whole recording for dictation) posted as a raw invoke
 * body with the ids in headers, and on Linux the microphone itself, recorded by the shell
 * (`audio_input.rs`) and streamed back over a `Channel` as raw float samples.
 */

import { Channel, invoke } from "@tauri-apps/api/core";
import { isRecord } from "../../domain/is-record.js";
import {
  readTransportFailure,
  type DictationResult,
  type NativeMicrophone,
  type NativeMicrophoneDevice,
  type SpeechStreamHandle,
  type SpeechStreamResult,
  type SpeechTransport,
  type TalkAudioAnswer
} from "../../domain/speech-transport.js";
import { isTauriRuntime } from "./tauri-transport.js";

function bytesOf(message: unknown): Uint8Array | null {
  if (message instanceof ArrayBuffer) return new Uint8Array(message);
  if (ArrayBuffer.isView(message)) {
    return new Uint8Array(message.buffer, message.byteOffset, message.byteLength);
  }
  if (Array.isArray(message)) return Uint8Array.from(message as number[]);
  return null;
}

function openStream(
  connectionId: string,
  streamId: string,
  onBytes: (bytes: Uint8Array) => void
): SpeechStreamHandle {
  const channel = new Channel<unknown>((message) => {
    const bytes = bytesOf(message);
    if (bytes !== null && bytes.length > 0) onBytes(bytes);
  });
  const finished = invoke<unknown>("speech_stream_open", {
    connectionId,
    streamId,
    onBytes: channel
  }).then(
    (end): SpeechStreamResult => ({ outcome: end === "cancelled" ? "cancelled" : "ended" }),
    (error: unknown): SpeechStreamResult => ({
      outcome: "failed",
      failure: readTransportFailure(error)
    })
  );
  return {
    finished,
    cancel() {
      void invoke("speech_stream_cancel", { streamId }).catch(() => {});
    }
  };
}

async function postAudio(
  connectionId: string,
  sessionId: string,
  pcm: Uint8Array
): Promise<TalkAudioAnswer> {
  const answer = await invoke<unknown>("speech_talk_audio", pcm, {
    headers: { "x-connection-id": connectionId, "x-session-id": sessionId }
  });
  if (!isRecord(answer) || typeof answer.accepted !== "boolean") {
    return { accepted: false, reason: "unexpected answer" };
  }
  return typeof answer.reason === "string"
    ? { accepted: answer.accepted, reason: answer.reason }
    : { accepted: answer.accepted };
}

async function dictate(connectionId: string, pcm: Uint8Array): Promise<DictationResult> {
  try {
    const answer = await invoke<unknown>("speech_dictate", pcm, {
      headers: { "x-connection-id": connectionId }
    });
    if (!isRecord(answer) || typeof answer.text !== "string") {
      return {
        ok: false,
        failure: { kind: "invalid", message: "unexpected answer" }
      };
    }
    return typeof answer.locale === "string"
      ? { ok: true, text: answer.text, locale: answer.locale }
      : { ok: true, text: answer.text };
  } catch (error) {
    return { ok: false, failure: readTransportFailure(error) };
  }
}

async function listMicrophones(): Promise<NativeMicrophoneDevice[] | null> {
  try {
    const list = await invoke<unknown>("microphone_list");
    if (!Array.isArray(list)) return null;
    return list.flatMap((entry: unknown) =>
      isRecord(entry) && typeof entry.id === "string" && typeof entry.label === "string"
        ? [{ id: entry.id, label: entry.label }]
        : []
    );
  } catch {
    return null;
  }
}

async function openMicrophone(
  deviceId: string | undefined,
  onSamples: (samples: Float32Array) => void,
  onEnded: () => void
): Promise<NativeMicrophone | null> {
  let stopped = false;
  const channel = new Channel<unknown>((message) => {
    const bytes = bytesOf(message);
    if (stopped || bytes === null) return;
    if (bytes.length === 0) {
      stopped = true;
      onEnded();
      return;
    }
    const whole = bytes.length - (bytes.length % 4);
    onSamples(new Float32Array(bytes.slice(0, whole).buffer));
  });
  try {
    const id = await invoke<unknown>("microphone_start", {
      device: deviceId ?? null,
      onAudio: channel
    });
    if (typeof id !== "number") return null;
    return {
      stop() {
        stopped = true;
        void invoke("microphone_stop", { id }).catch(() => {});
      }
    };
  } catch {
    stopped = true;
    return null;
  }
}

export function createTauriSpeechTransport(): SpeechTransport {
  return {
    available: isTauriRuntime(),
    openStream,
    postAudio,
    dictate,
    listMicrophones,
    openMicrophone
  };
}
