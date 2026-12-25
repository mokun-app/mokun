/**
 * Read-aloud and talk mode over IPC. The processor validates, gates on the
 * model terms and hands over to the speech host (`speech/speech-host.ts`);
 * audio itself flows on the stream route. Talk calls act on the chat the
 * envelope names (session-scoped), through that chat's deps.
 */

import type { AppSettings } from "../../settings/app-settings.js";
import { resolveDisplayLocale } from "../../utils/display-locale.js";
import {
  SPEECH_TERMS_VERSION,
  speechTermsAccepted,
  speechTermsWire
} from "../../speech/speech-terms.js";
import { SpeechRefusal } from "../../speech/speech-stream-registry.js";
import { listSpeechVoices } from "../../speech/speech-voices.js";
import { SPEECH_ENGINE_IDS } from "../../speech/speech-types.js";
import type { SpeechHost } from "../../speech/speech-host.js";
import type { TalkSessionPorts } from "../../speech/talk/talk-types.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import type { IpcActionProcessor } from "../action-router.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { IPC_SPEECH_METHODS, type IpcActionResult, type IpcMethod } from "../protocol.js";
import type { SpeechRefusalCode, SpeechRefused } from "../protocol/speech.js";
import { admitSendOnce } from "./generation-send.js";

/**
 * Longest text one read-aloud call takes; a longer message is read in parts by the client.
 * @provenance cap
 */
const MAX_READ_ALOUD_CHARS = 100_000;

/**
 * Longest turn one `talkSubmit` takes: a spoken or dictated turn, far below a pasted document.
 * @provenance cap
 */
const MAX_TALK_TURN_CHARS = 20_000;

export interface SpeechProcessorContext {
  deps: IpcServerDeps;
  broadcastState(): void;
}

function refused(code: SpeechRefusalCode, error: string): { handled: true; result: SpeechRefused } {
  return { handled: true, result: { success: false, code, error } };
}

function stringParam(params: unknown, key: string): string | undefined {
  const value = (params as Record<string, unknown> | null | undefined)?.[key];
  return typeof value === "string" ? value : undefined;
}

function globalSettings(deps: Pick<IpcServerDeps, "getSettings">): Partial<AppSettings> {
  return deps.getSettings?.({ scope: "global" }) ?? {};
}

function status(
  deps: Pick<IpcServerDeps, "getSettings">,
  host: SpeechHost,
  params: unknown
): IpcActionResult {
  const settings = globalSettings(deps);
  const availability = host.synthesizer.availability();
  const engines = Object.fromEntries(
    SPEECH_ENGINE_IDS.map((engine) => [engine, { available: availability[engine].available }])
  ) as Record<(typeof SPEECH_ENGINE_IDS)[number], { available: boolean }>;
  return {
    handled: true,
    result: {
      success: true,
      engines,
      recognition: { available: host.recognitionAvailable() },
      dictation: { available: host.dictationAvailable() },
      voices: [...listSpeechVoices()],
      terms: speechTermsWire(settings, resolveDisplayLocale(stringParam(params, "locale"))),
      settings: {
        voiceId: settings.speechVoiceId || null,
        speed: settings.speechSpeed ?? 1
      }
    }
  };
}

async function acceptTerms(
  deps: Pick<IpcServerDeps, "changeSettings">,
  params: unknown
): Promise<IpcActionResult> {
  const version = (params as { version: number }).version;
  if (version !== SPEECH_TERMS_VERSION) {
    return refused("version_mismatch", `the current terms are version ${SPEECH_TERMS_VERSION}`);
  }
  if (!deps.changeSettings) return refused("unavailable", "settings are not available");
  await deps.changeSettings((current) => ({ ...current, speechTermsAcceptedVersion: version }));
  return { handled: true, result: { success: true, version } };
}

/** The fastest and slowest pace the synthesizer speaks at. @provenance contract */
const SPEECH_SPEED_RANGE = { min: 0.5, max: 2 } as const;

/**
 * Voice and pace only: changed on the stored settings, so no other key moves.
 * `voiceId: null` resets to the engine default, stored as `""` so the reset survives the
 * whole-settings merge (an absent key is kept there); absent keeps the stored voice.
 */
async function setPreferences(
  deps: Pick<IpcServerDeps, "changeSettings">,
  params: unknown
): Promise<IpcActionResult> {
  const { voiceId, speed } = params as { voiceId?: string | null; speed: number };
  if (!Number.isFinite(speed)) return refused("invalid", "speed must be a number");
  if (!deps.changeSettings) return refused("unavailable", "settings are not available");
  const clamped = Math.min(SPEECH_SPEED_RANGE.max, Math.max(SPEECH_SPEED_RANGE.min, speed));
  const voice =
    voiceId === null
      ? ""
      : typeof voiceId === "string" && voiceId.trim() !== ""
        ? voiceId
        : undefined;
  await deps.changeSettings((current) => ({
    ...current,
    ...(voice !== undefined ? { speechVoiceId: voice } : {}),
    speechSpeed: clamped
  }));
  return { handled: true, result: { success: true } };
}

function synthesize(
  deps: Pick<IpcServerDeps, "getSettings" | "store">,
  host: SpeechHost,
  params: unknown
): IpcActionResult {
  const settings = globalSettings(deps);
  if (!speechTermsAccepted(settings)) {
    return refused("terms_required", "accept the model terms first");
  }
  const text = stringParam(params, "text") ?? "";
  if (text.trim() === "" || text.length > MAX_READ_ALOUD_CHARS) {
    return refused("invalid", "text must be non-empty and within the read-aloud limit");
  }
  const voiceId = stringParam(params, "voiceId") || settings.speechVoiceId || undefined;
  try {
    const { streamId } = host.readAloud({
      sessionId: deps.store.getState().sessionId,
      text,
      lang: stringParam(params, "lang"),
      voiceId,
      speed: settings.speechSpeed,
      messageId: stringParam(params, "messageId"),
      output: stringParam(params, "output") === "text" ? "text" : "audio"
    });
    return { handled: true, result: { success: true, streamId } };
  } catch (error) {
    if (error instanceof SpeechRefusal) return refused(error.code, error.message);
    throw error;
  }
}

function talkPorts(
  deps: Pick<
    IpcServerDeps,
    | "agentController"
    | "attachments"
    | "gatewayForProvider"
    | "getBrowserPane"
    | "getSettings"
    | "persistSession"
    | "store"
    | "workspaceRoot"
  >,
  host: SpeechHost
): TalkSessionPorts {
  return {
    sessionId: deps.store.getState().sessionId,
    store: deps.store,
    synthesizer: host.synthesizer,
    streams: host.streams,
    submit: (text, clientMessageId) =>
      admitSendOnce(deps, { text, ...(clientMessageId ? { clientMessageId } : {}) }, undefined),
    cancelRun: () => {
      deps.agentController.cancel();
      deps.getBrowserPane?.()?.drive.reset();
    },
    cutHistory: (original, kept) => {
      deps.agentController.cutAssistantTextInHistory(original, kept);
    },
    persist: () => deps.persistSession?.(),
    settings: () => {
      const settings = globalSettings(deps);
      return { voiceId: settings.speechVoiceId || undefined, speed: settings.speechSpeed };
    }
  };
}

function talkStart(
  deps: Pick<
    IpcServerDeps,
    | "agentController"
    | "attachments"
    | "gatewayForProvider"
    | "getBrowserPane"
    | "getSettings"
    | "persistSession"
    | "store"
    | "workspaceRoot"
  >,
  host: SpeechHost,
  params: unknown
): IpcActionResult {
  if (!speechTermsAccepted(globalSettings(deps))) {
    return refused("terms_required", "accept the model terms first");
  }
  const { locale, output } = params as { locale: string; output: "audio" | "text" };
  try {
    const session = host.startTalk(talkPorts(deps, host), { locale, output });
    return { handled: true, result: { success: true, streamId: session.streamId } };
  } catch (error) {
    if (error instanceof SpeechRefusal) return refused(error.code, error.message);
    throw error;
  }
}

async function talkCall(
  deps: Pick<IpcServerDeps, "store">,
  host: SpeechHost,
  method: string,
  params: unknown
): Promise<IpcActionResult> {
  const session = host.talk(deps.store.getState().sessionId);
  if (method === "talkStop") {
    host.stopTalk(deps.store.getState().sessionId);
    return { handled: true, result: { success: session !== undefined } };
  }
  if (!session) return refused("no_talk_session", "talk mode is not on for this chat");
  if (method === "talkInterrupt") {
    await session.interrupt("client");
    return { handled: true, result: { success: true } };
  }
  if (method === "talkPlayback") {
    const known = session.played(stringParam(params, "chunkId") ?? "");
    return { handled: true, result: { success: known } };
  }
  const { text, locale, clientMessageId } = params as {
    text: string;
    locale: string;
    clientMessageId?: string;
  };
  if (text.length > MAX_TALK_TURN_CHARS) {
    return refused("invalid", "the turn is longer than a talk turn may be");
  }
  const sent = await session.submit(text, locale, clientMessageId);
  return {
    handled: true,
    result: {
      success: sent.success,
      ...(sent.queued ? { queued: true } : {}),
      ...(sent.reason ? { reason: sent.reason } : {})
    }
  };
}

export async function handleSpeechAction(
  context: SpeechProcessorContext,
  method: string,
  params: unknown
): Promise<IpcActionResult> {
  if (!IPC_SPEECH_METHODS.has(method as IpcMethod)) return { handled: false };
  const { deps } = context;
  const host = deps.speech;
  if (!host) return refused("unavailable", "speech is not available in this runtime");
  try {
    switch (method) {
      case "speechStatus":
        return status(deps, host, params);
      case "speechAcceptTerms":
        return await acceptTerms(deps, params);
      case "speechSetPreferences":
        return await setPreferences(deps, params);
      case "speechSynthesize":
        return synthesize(deps, host, params);
      case "speechCancel":
        return {
          handled: true,
          result: { success: host.streams.cancel(stringParam(params, "streamId") ?? "") }
        };
      case "talkStart":
        return talkStart(deps, host, params);
      default:
        return await talkCall(deps, host, method, params);
    }
  } catch (error) {
    return refused("unavailable", unknownErrorMessage(error, `${method} failed`));
  }
}

/** The router's entry for the speech methods. */
export function speechProcessor(context: SpeechProcessorContext): IpcActionProcessor {
  return {
    name: "speech",
    handle: (method, params) => handleSpeechAction(context, method, params)
  };
}
