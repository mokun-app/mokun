/**
 * The app's one talk, read-aloud and dictation controller, wired to the real shell, the
 * bound runtime port, the real audio graph and the consent store. Features read them through
 * `use-talk-mode.ts`, `use-dictation.ts` and `features/chat/read-aloud.ts`; tests build their own with fakes.
 */

import { createTauriSpeechTransport } from "../../infrastructure/tauri/speech-bridge.js";
import { audioContextAvailable } from "./audio-context.js";
import {
  listAudioDevices,
  watchAudioDevices,
  startMicrophone,
  type AudioDevice,
  type MicrophoneCapture,
  type MicrophoneOptions
} from "./mic-capture.js";
import { ReadAloudController } from "./read-aloud-controller.js";
import { prepareSpeechAudio } from "./speech-audio.js";
import { ensureTermsAccepted } from "./speech-consent.js";
import { INPUT_DEVICE_KEY, readDevicePreference } from "./speech-devices.js";
import { SpeechPlayer } from "./speech-player.js";
import { currentSpeechRuntime } from "./speech-runtime.js";
import { DictationController } from "./dictation-controller.js";
import { TalkController } from "./talk-controller.js";

const transport = createTauriSpeechTransport();

let readAloud: ReadAloudController | null = null;
let talk: TalkController | null = null;
let dictation: DictationController | null = null;

function captureSupported(): boolean {
  return (
    audioContextAvailable() &&
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function"
  );
}

function openMicrophone(options: MicrophoneOptions): Promise<MicrophoneCapture> {
  return startMicrophone({ openNative: transport.openMicrophone, ...options });
}

/** The microphones to pick from: the shell's (Linux: PipeWire), else the webview's. */
export async function listInputDevices(): Promise<AudioDevice[]> {
  return (await transport.listMicrophones()) ?? listAudioDevices("audioinput");
}

export function readAloudController(): ReadAloudController {
  readAloud ??= new ReadAloudController({
    port: currentSpeechRuntime,
    transport: () => transport,
    createPlayer: (events) => new SpeechPlayer(events),
    ensureTerms: ensureTermsAccepted,
    prepareAudio: prepareSpeechAudio,
    talkActive: () => talk !== null && talk.getState().stage !== "off"
  });
  return readAloud;
}

export function talkController(): TalkController {
  talk ??= new TalkController({
    port: currentSpeechRuntime,
    transport: () => transport,
    startMicrophone: openMicrophone,
    captureSupported,
    createPlayer: (events) => new SpeechPlayer(events),
    watchDevices: watchAudioDevices,
    ensureTerms: ensureTermsAccepted,
    stopReadAloud: () => readAloudController().stop(),
    prepareAudio: prepareSpeechAudio,
    locale: () => (typeof navigator !== "undefined" && navigator.language) || "en",
    inputDevice: () => readDevicePreference(INPUT_DEVICE_KEY),
    newId: () => crypto.randomUUID(),
    now: () => performance.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    setTimer: (run, ms) => setTimeout(run, ms),
    clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)
  });
  return talk;
}

export function dictationController(): DictationController {
  dictation ??= new DictationController({
    port: currentSpeechRuntime,
    transport: () => transport,
    startMicrophone: openMicrophone,
    captureSupported,
    ensureTerms: ensureTermsAccepted,
    talkActive: () => talk !== null && talk.getState().stage !== "off",
    stopReadAloud: () => readAloudController().stop(),
    prepareAudio: prepareSpeechAudio,
    inputDevice: () => readDevicePreference(INPUT_DEVICE_KEY),
    now: () => performance.now()
  });
  return dictation;
}
