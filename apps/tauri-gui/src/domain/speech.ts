/**
 * Speech plane wire decoding (`packages/runtime/src/ipc/protocol/speech.ts`): what the
 * voices can do here, the terms the user has to accept, and why a call was refused. Tolerant
 * readers — a field of a newer runtime is ignored, a malformed answer is `null`.
 */

import { isRecord } from "./is-record.js";

export type SpeechEngineId = "supertonic" | "kokoro-zh";

export interface SpeechVoice {
  /** `<engine>:<code>`, stable across releases. */
  id: string;
  engine: string;
  name: string;
  gender: string;
  /** Primary language subtags the voice speaks. */
  languages: string[];
}

export interface SpeechTerms {
  /** The version the runtime asks for. */
  version: number;
  /** The stored acceptance covers `version`. */
  accepted: boolean;
  locale: string;
  title: string;
  /** Plain text: intro, heading, one `- ` line per restriction, closing. */
  text: string;
}

export interface SpeechStatus {
  /** At least one engine can speak in this build. */
  canSpeak: boolean;
  /** The runtime recognizes speech itself (the microphone route); false = no talk mode here. */
  recognitionAvailable: boolean;
  /** The runtime transcribes one recording (dictation): whisper alone, no voices or VAD needed. */
  dictationAvailable: boolean;
  voices: SpeechVoice[];
  terms: SpeechTerms;
  /** `voiceId` null = the automatic voice. */
  settings: { voiceId: string | null; speed: number };
}

export function readSpeechStatus(value: unknown): SpeechStatus | null {
  if (!isRecord(value) || value.success !== true) return null;
  const engines = isRecord(value.engines) ? value.engines : {};
  const available = (id: SpeechEngineId): boolean =>
    isRecord(engines[id]) && engines[id].available === true;
  const terms = isRecord(value.terms) ? value.terms : null;
  if (terms === null || typeof terms.version !== "number") return null;
  const settings = isRecord(value.settings) ? value.settings : {};
  return {
    canSpeak: available("supertonic") || available("kokoro-zh"),
    recognitionAvailable: isRecord(value.recognition) && value.recognition.available === true,
    dictationAvailable: isRecord(value.dictation) && value.dictation.available === true,
    voices: Array.isArray(value.voices) ? value.voices.flatMap(readVoice) : [],
    terms: {
      version: terms.version,
      accepted: terms.accepted === true,
      locale: typeof terms.locale === "string" ? terms.locale : "",
      title: typeof terms.title === "string" ? terms.title : "",
      text: typeof terms.text === "string" ? terms.text : ""
    },
    settings: {
      voiceId: typeof settings.voiceId === "string" ? settings.voiceId : null,
      speed: typeof settings.speed === "number" && settings.speed > 0 ? settings.speed : 1
    }
  };
}

function readVoice(value: unknown): SpeechVoice[] {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.name !== "string") return [];
  return [
    {
      id: value.id,
      engine: typeof value.engine === "string" ? value.engine : "",
      name: value.name,
      gender: typeof value.gender === "string" ? value.gender : "",
      languages: Array.isArray(value.languages)
        ? value.languages.filter((tag): tag is string => typeof tag === "string")
        : []
    }
  ];
}

/** Why the runtime refused a speech call; one this client does not know reads as `invalid`. */
export type SpeechRefusalCode =
  | "terms_required"
  | "too_many_streams"
  | "unavailable"
  | "no_talk_session"
  | "version_mismatch"
  | "invalid";

const REFUSALS: ReadonlySet<string> = new Set([
  "terms_required",
  "too_many_streams",
  "unavailable",
  "no_talk_session",
  "version_mismatch",
  "invalid"
]);

export interface SpeechRefusal {
  code: SpeechRefusalCode;
  /** The runtime's own text (English, for diagnostics; never shown as is). */
  message: string;
}

/** The refusal of `{ success: false, code, error }`, or null when the answer is not one. */
export function readSpeechRefusal(value: unknown): SpeechRefusal | null {
  if (!isRecord(value) || value.success !== false) return null;
  const code =
    typeof value.code === "string" && REFUSALS.has(value.code)
      ? (value.code as SpeechRefusalCode)
      : "invalid";
  return { code, message: typeof value.error === "string" ? value.error : "" };
}

/** `{ success: true, streamId }` of `speechSynthesize` / `talkStart`. */
export function readOpenedStream(value: unknown): string | null {
  return isRecord(value) && value.success === true && typeof value.streamId === "string"
    ? value.streamId
    : null;
}
