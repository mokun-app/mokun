/**
 * Microphone capture for talk mode and dictation: the shell's own capture where it has one
 * (Linux), else `getUserMedia` with the engine's echo cancellation, an `AudioWorklet` (a
 * `ScriptProcessorNode` where the engine has none) in the shared context; `mic-pipeline.ts`
 * after either. The track's own settings say whether the echo is really cancelled
 * (`speech-echo-policy.ts`): trust nothing else.
 */

import { toError } from "../../domain/unknown-error.js";
import { sharedAudioContext } from "./audio-context.js";
import { echoCancelling } from "./speech-echo-policy.js";
import { createMicPipeline, type MicPipeline } from "./mic-pipeline.js";
import { RECOGNITION_SAMPLE_RATE } from "./speech-pcm.js";
import type { NativeMicrophone } from "../../domain/speech-transport.js";

/** Why the microphone could not be opened. */
export type MicrophoneFailure =
  /** The user or the system (OS privacy switch, WebView policy) refused access. */
  | "permission-denied"
  /** No input device; on WebKitGTK also what missing GStreamer plugins look like. */
  | "no-microphone"
  /** Another app holds it, or the device failed to start. */
  | "not-readable"
  /** This webview has no capture API (media streams off, insecure origin). */
  | "unsupported"
  /** The engine neither answered nor refused (no prompt on WebKitGTK without its portal). */
  | "timeout"
  | "start-failed";

/** `getUserMedia` that neither resolves nor rejects is a stuck permission prompt. @provenance design */
const CAPTURE_START_TIMEOUT_MS = 15_000;

export function microphoneFailureOf(error: unknown): MicrophoneFailure {
  const name =
    typeof error === "object" && error !== null ? (error as { name?: unknown }).name : "";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
    case "PermissionDeniedError":
      return "permission-denied";
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
      return "no-microphone";
    case "NotReadableError":
    case "TrackStartError":
    case "AbortError":
      return "not-readable";
    default:
      return "start-failed";
  }
}

/**
 * Mono voice capture for speech recognition. Echo cancellation stays (talk mode's own voice must
 * not come back in); noise suppression and gain control stay off: whisper reads raw speech better.
 * Measured on WebKitGTK 2.52 with one German question: suppression alone turned it into "The field
 * is 12, 12.", gain control alone into "Wie viel ist 12? 12.", echo cancellation alone kept it
 * intact. `channelCount` is `ideal`, not `exact`: a stereo-only microphone fails an exact mono
 * request on WebKitGTK. A remembered device is an `ideal` pick too, so one that was unplugged
 * falls back to the default instead of failing.
 */
export function microphoneConstraints(deviceId?: string): MediaStreamConstraints {
  return {
    audio: {
      echoCancellation: true,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: { ideal: 1 },
      ...(deviceId ? { deviceId: { ideal: deviceId } } : {})
    }
  };
}

export class MicrophoneError extends Error {
  constructor(readonly failure: MicrophoneFailure) {
    super(`microphone: ${failure}`);
    this.name = "MicrophoneError";
  }
}

export interface MicrophoneCapture {
  /** The engine really cancels the echo of the app's own output (`track.getSettings()`). */
  readonly echoCancelling: boolean;
  /** Smoothed input level, 0..1. */
  level(): number;
  /** Whether 16 kHz batches leave (see `MicPipeline.setOpen`). */
  setOpen(open: boolean): void;
  /** Releases the device; the shared context stays. */
  stop(): void;
}

export interface MicrophoneOptions {
  deviceId?: string | undefined;
  /**
   * The shell's own capture (`SpeechTransport.openMicrophone`; Linux), tried first: WebKitGTK's
   * Web Audio capture pads late blocks with silence. Null from it = the webview captures.
   */
  openNative?:
    | ((
        deviceId: string | undefined,
        onSamples: (samples: Float32Array) => void,
        onEnded: () => void
      ) => Promise<NativeMicrophone | null>)
    | undefined;
  /** One batch of 16 kHz mono s16le PCM. */
  onPcm(pcm: Uint8Array): void;
  /** The device went away or was taken (track ended) while capturing. */
  onEnded(): void;
}

function withTimeout<T>(work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new MicrophoneError("timeout")),
      CAPTURE_START_TIMEOUT_MS
    );
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(toError(error));
      }
    );
  });
}

async function openStream(deviceId: string | undefined): Promise<MediaStream> {
  const devices = typeof navigator === "undefined" ? undefined : navigator.mediaDevices;
  if (!devices || typeof devices.getUserMedia !== "function") {
    throw new MicrophoneError("unsupported");
  }
  try {
    return await withTimeout(devices.getUserMedia(microphoneConstraints(deviceId)));
  } catch (error) {
    if (error instanceof MicrophoneError) throw error;
    throw new MicrophoneError(microphoneFailureOf(error));
  }
}

/** Taps the stream's first channel into `onBlock`; returns what to disconnect afterwards. */
async function tapStream(
  context: AudioContext,
  stream: MediaStream,
  workletUrl: string | undefined,
  onBlock: (block: Float32Array) => void
): Promise<() => void> {
  const source = context.createMediaStreamSource(stream);
  // Pulled, but silent: a capture node with no path to the destination may never be processed.
  const mute = context.createGain();
  mute.gain.value = 0;
  mute.connect(context.destination);
  const nodes: AudioNode[] = [source, mute];
  try {
    if (typeof AudioWorkletNode === "function" && workletUrl !== undefined) {
      await context.audioWorklet.addModule(workletUrl);
      const node = new AudioWorkletNode(context, "mokun-mic-capture", { numberOfOutputs: 0 });
      node.port.onmessage = (event: MessageEvent<unknown>) => {
        if (event.data instanceof Float32Array) onBlock(event.data);
      };
      source.connect(node);
      nodes.push(node);
    } else {
      throw new Error("no AudioWorklet");
    }
  } catch {
    const node = context.createScriptProcessor(4096, 1, 1);
    node.onaudioprocess = (event) => onBlock(new Float32Array(event.inputBuffer.getChannelData(0)));
    source.connect(node);
    node.connect(mute);
    nodes.push(node);
  }
  return () => {
    for (const node of nodes) node.disconnect();
  };
}

/** The shell's capture behind the same pipeline; it reports no echo cancellation (half duplex). */
async function startNative(
  options: MicrophoneOptions,
  open: NonNullable<MicrophoneOptions["openNative"]>
): Promise<MicrophoneCapture | null> {
  const pipeline = createMicPipeline(RECOGNITION_SAMPLE_RATE, options.onPcm);
  let stopped = false;
  const microphone = await open(
    options.deviceId,
    (samples) => pipeline.push(samples),
    () => {
      if (!stopped) options.onEnded();
    }
  );
  if (!microphone) return null;
  return {
    echoCancelling: false,
    level: () => pipeline.level(),
    setOpen: (open) => pipeline.setOpen(open),
    stop() {
      stopped = true;
      microphone.stop();
    }
  };
}

export async function startMicrophone(
  options: MicrophoneOptions,
  workletUrl?: string
): Promise<MicrophoneCapture> {
  const native = options.openNative ? await startNative(options, options.openNative) : null;
  if (native) return native;
  const stream = await openStream(options.deviceId);
  const context = sharedAudioContext();
  const track = stream.getAudioTracks()[0];
  if (!track) {
    stream.getTracks().forEach((each) => each.stop());
    throw new MicrophoneError("no-microphone");
  }
  const pipeline: MicPipeline = createMicPipeline(context.sampleRate, options.onPcm);
  let untap: () => void;
  try {
    const url = workletUrl ?? (await import("./mic-worklet-url.js")).default;
    untap = await tapStream(context, stream, url, (block) => pipeline.push(block));
  } catch {
    stream.getTracks().forEach((each) => each.stop());
    throw new MicrophoneError("start-failed");
  }
  let stopped = false;
  track.onended = () => {
    if (!stopped) options.onEnded();
  };
  return {
    echoCancelling: echoCancelling(track.getSettings()),
    level: () => pipeline.level(),
    setOpen: (open) => pipeline.setOpen(open),
    stop() {
      stopped = true;
      track.onended = null;
      untap();
      stream.getTracks().forEach((each) => each.stop());
    }
  };
}

export interface AudioDevice {
  id: string;
  label: string;
}

/** Input or output devices; labels are empty until the microphone was granted once. */
export async function listAudioDevices(kind: "audioinput" | "audiooutput"): Promise<AudioDevice[]> {
  const devices = typeof navigator === "undefined" ? undefined : navigator.mediaDevices;
  if (!devices || typeof devices.enumerateDevices !== "function") return [];
  try {
    return (await devices.enumerateDevices())
      .filter((device) => device.kind === kind)
      .map((device) => ({ id: device.deviceId, label: device.label }));
  } catch {
    return [];
  }
}

/** Calls `onChange` when a device appears or goes away; returns the unsubscribe. */
export function watchAudioDevices(onChange: () => void): () => void {
  const devices = typeof navigator === "undefined" ? undefined : navigator.mediaDevices;
  if (!devices || typeof devices.addEventListener !== "function") return () => {};
  devices.addEventListener("devicechange", onChange);
  return () => devices.removeEventListener("devicechange", onChange);
}
