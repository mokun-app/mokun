/** Fakes for the speech plane's tests: a runtime port, a scriptable transport, a player and a microphone. */

import { vi, type Mock } from "vitest";
import type { SpeechStatus } from "../../domain/speech.js";
import { readTalkState, type TalkState } from "../../domain/talk-state.js";
import type {
  DictationResult,
  SpeechStreamHandle,
  SpeechStreamResult,
  SpeechTransport
} from "../../domain/speech-transport.js";
import type { MicrophoneCapture, MicrophoneOptions } from "./mic-capture.js";
import type { SpeechApi, SpeechResult } from "./speech-api.js";
import type { SpeechFrame } from "./speech-frames.js";
import { ReadAloudController } from "./read-aloud-controller.js";
import type { SpeechPlayerEvents } from "./speech-player.js";
import type { SpeechRuntimePort } from "./speech-runtime.js";

export const OK: SpeechResult<null> = { ok: true, value: null };

export const STATUS: SpeechStatus = {
  canSpeak: true,
  recognitionAvailable: true,
  dictationAvailable: true,
  voices: [],
  terms: { version: 1, accepted: true, locale: "en", title: "Terms", text: "Body" },
  settings: { voiceId: null, speed: 1 }
};

export function fakeApi(overrides: Partial<Record<keyof SpeechApi, unknown>> = {}) {
  const api = {
    status: vi.fn(async () => ({ ok: true, value: STATUS }) as SpeechResult<SpeechStatus>),
    acceptTerms: vi.fn(async () => OK),
    setPreferences: vi.fn(async () => OK),
    synthesize: vi.fn(async () => ({ ok: true, value: { streamId: "read-1" } })),
    cancel: vi.fn(async () => OK),
    talkStart: vi.fn(async () => ({ ok: true, value: { streamId: "talk-1" } })),
    talkStop: vi.fn(async () => OK),
    talkSubmit: vi.fn(async () => ({ ok: true, value: { queued: false } })),
    talkPlayback: vi.fn(async () => OK),
    talkInterrupt: vi.fn(async () => OK),
    ...overrides
  };
  return api;
}

export function fakePort(api: ReturnType<typeof fakeApi> = fakeApi()) {
  const listeners = new Set<() => void>();
  let focused: string | null = "chat-1";
  let connection: string | null = "conn-1";
  let talk: TalkState | null = null;
  const port: SpeechRuntimePort = {
    api: api as unknown as SpeechApi,
    connectionId: () => connection,
    focusedSessionId: () => focused,
    talkState: () => talk,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
  const emit = () => listeners.forEach((listener) => listener());
  return {
    port,
    api,
    emit,
    listenerCount: () => listeners.size,
    focus(id: string | null) {
      focused = id;
      emit();
    },
    disconnect() {
      connection = null;
    },
    setTalk(wire: unknown) {
      talk = readTalkState(wire);
      emit();
    }
  };
}

/** A transport whose streams the test drives: `open()` returns the live handle control. */
export function fakeTransport(available = true) {
  const opens: Array<{
    connectionId: string;
    streamId: string;
    deliver(bytes: Uint8Array): void;
    finish(result: SpeechStreamResult): void;
    cancelled: boolean;
  }> = [];
  const posted: Array<{ connectionId: string; sessionId: string; pcm: Uint8Array }> = [];
  const dictated: Array<{ connectionId: string; pcm: Uint8Array }> = [];
  const dictations: DictationResult[] = [];
  const transport: SpeechTransport = {
    available,
    openStream(connectionId, streamId, onBytes): SpeechStreamHandle {
      let finish!: (result: SpeechStreamResult) => void;
      const finished = new Promise<SpeechStreamResult>((resolve) => (finish = resolve));
      const control = {
        connectionId,
        streamId,
        deliver: onBytes,
        finish,
        cancelled: false
      };
      opens.push(control);
      return {
        finished,
        cancel() {
          control.cancelled = true;
          finish({ outcome: "cancelled" });
        }
      };
    },
    async postAudio(connectionId, sessionId, pcm) {
      posted.push({ connectionId, sessionId, pcm });
      return { accepted: true };
    },
    async dictate(connectionId, pcm) {
      dictated.push({ connectionId, pcm });
      return dictations.shift() ?? { ok: true, text: "hello" };
    },
    async listMicrophones() {
      return null;
    },
    async openMicrophone() {
      return null;
    }
  };
  return { transport, opens, posted, dictated, dictations };
}

/** The bytes of one stream frame, as the runtime writes them. */
export function frameBytes(
  header: Record<string, unknown>,
  payload = new Uint8Array(0)
): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(header));
  const out = new Uint8Array(8 + json.length + payload.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, json.length, true);
  out.set(json, 4);
  view.setUint32(4 + json.length, payload.length, true);
  out.set(payload, 8 + json.length);
  return out;
}

export function audioFrameBytes(
  chunkId: string,
  textStart: number,
  textEnd: number,
  extra = {}
): Uint8Array {
  return frameBytes(
    {
      kind: "audio",
      seq: 0,
      chunkId,
      sampleRate: 24000,
      textStart,
      textEnd,
      messageId: "m1",
      ...extra
    },
    new Uint8Array(480)
  );
}

type AudioFrame = Extract<SpeechFrame, { kind: "audio" }>;

export interface FakePlayer {
  frames: AudioFrame[];
  events: SpeechPlayerEvents;
  enqueue: Mock<(frame: AudioFrame) => void>;
  stop: Mock<() => void>;
  flush: Mock<() => void>;
  level: Mock<() => number>;
  isPlaying: () => boolean;
  waitUntilSilent: Mock<() => Promise<void>>;
  dispose: Mock<() => void>;
  setPlaying(next: boolean): void;
}

export function fakePlayer(events: SpeechPlayerEvents): FakePlayer {
  const frames: AudioFrame[] = [];
  let playing = false;
  const player: FakePlayer = {
    frames,
    events,
    enqueue: vi.fn((frame: AudioFrame) => void frames.push(frame)),
    stop: vi.fn(() => {
      frames.length = 0;
    }),
    flush: vi.fn(),
    level: vi.fn(() => 0.4),
    isPlaying: () => playing,
    waitUntilSilent: vi.fn(async () => {}),
    dispose: vi.fn(),
    setPlaying(next: boolean) {
      playing = next;
      events.onPlayingChange?.(next);
    }
  };
  return player;
}

export function fakeMicrophone(echo: boolean) {
  const control = {
    options: null as MicrophoneOptions | null,
    open: true,
    stopped: false,
    capture: {
      echoCancelling: echo,
      level: () => 0.3,
      setOpen(open: boolean) {
        control.open = open;
      },
      stop() {
        control.stopped = true;
      }
    } satisfies MicrophoneCapture
  };
  return control;
}

/** A read-aloud controller over fakes, for views that toggle read-aloud through the facade (`features/chat/read-aloud.ts`). */
export function fakeReadAloudController(): ReadAloudController {
  const port = fakePort();
  const transport = fakeTransport(true);
  return new ReadAloudController({
    port: () => port.port,
    transport: () => transport.transport,
    createPlayer: (events) => fakePlayer(events),
    ensureTerms: async () => true,
    prepareAudio() {},
    talkActive: () => false
  });
}
