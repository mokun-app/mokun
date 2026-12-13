/** A stub of `useTalkMode()` for the talk views' tests: a state to read and spies for the actions. */

import { vi } from "vitest";
import type { TalkBeingPhase } from "../../domain/talk-being.js";
import type { TalkState } from "../../domain/talk-state.js";
import type { TalkModeApi } from "../../application/speech/use-talk-mode.js";
import { EMPTY_CAPTION } from "../../application/speech/talk-caption.js";
import type { TalkModeState } from "../../application/speech/talk-types.js";
import { STATUS } from "../../application/speech/speech-test-kit.js";

export const RUNNING: TalkModeState = {
  stage: "running",
  muted: false,
  failure: null,
  notice: null,
  availability: { kind: "available" },
  sessionId: "chat-1",
  streamId: "talk-1",
  locale: "en-US",
  halfDuplex: false,
  microphoneHold: "none",
  playing: false,
  caption: EMPTY_CAPTION,
  speech: STATUS
};

export function runtimeState(patch: Partial<TalkState> = {}): TalkState {
  return {
    phase: "listening",
    locale: "en-US",
    output: "audio",
    streamId: "talk-1",
    startedAt: 1000,
    lastUserText: undefined,
    status: undefined,
    statusIcon: undefined,
    interruptedMessageId: undefined,
    ...patch
  };
}

export function fakeTalkApi(
  patch: {
    state?: Partial<TalkModeState>;
    runtime?: TalkState | null;
    phase?: TalkBeingPhase;
  } = {}
): TalkModeApi {
  const runtime = patch.runtime === undefined ? runtimeState() : patch.runtime;
  return {
    state: { ...RUNNING, ...patch.state },
    runtime,
    phase: patch.phase ?? runtime?.phase ?? "listening",
    levels: () => ({ input: 0, output: 0, being: 0 }),
    refreshAvailability: vi.fn(async () => {}),
    start: vi.fn(async () => {}),
    stop: vi.fn(),
    toggleMute: vi.fn(),
    interrupt: vi.fn(),
    submitText: vi.fn(async () => ({ ok: true as const, queued: false })),
    dismissFailure: vi.fn(),
    selectVoice: vi.fn(async () => {}),
    selectSpeed: vi.fn(async () => {}),
    setInputDevice: vi.fn(async () => {})
  };
}
