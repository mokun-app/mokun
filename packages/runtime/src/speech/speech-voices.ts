/**
 * The voices each engine ships, with stable ids. Display names are the engines'
 * own voice codes; clients localize around them.
 */

import { SUPERTONIC_LANGUAGES } from "./speech-routing.js";
import type { SpeechEngineId } from "./speech-types.js";

export type SpeechVoiceGender = "female" | "male";

export interface SpeechVoiceInfo {
  /** `<engine>:<code>`, stable across releases. */
  id: string;
  engine: SpeechEngineId;
  /** The engine's speaker id. */
  sid: number;
  name: string;
  gender: SpeechVoiceGender;
  /** Primary language subtags the voice speaks. */
  languages: readonly string[];
}

/** Presets in `voice.bin` order: the export merges the style files sorted by name (F1..F5, M1..M5). */
const SUPERTONIC_PRESETS = ["F1", "F2", "F3", "F4", "F5", "M1", "M2", "M3", "M4", "M5"] as const;

/** Kokoro v1.1-zh speaker ids: 0–2 English, then the Chinese female and male speakers. */
const KOKORO_ENGLISH = ["af_maple", "af_sol", "bf_vale"] as const;

/**
 * First Chinese female speaker id (3–57) of the sherpa-onnx export
 * (`scripts/kokoro/v1.1-zh/generate_voices_bin.py`).
 * @provenance external
 */
const KOKORO_FEMALE_FIRST = 3;

/**
 * Number of Chinese female speakers (3–57).
 * @provenance external
 */
const KOKORO_FEMALE_COUNT = 55;
const KOKORO_MALE_FIRST = KOKORO_FEMALE_FIRST + KOKORO_FEMALE_COUNT;

/**
 * Number of Chinese male speakers (58–102).
 * @provenance external
 */
const KOKORO_MALE_COUNT = 45;

function supertonicVoices(): SpeechVoiceInfo[] {
  return SUPERTONIC_PRESETS.map((code, sid) => ({
    id: `supertonic:${code}`,
    engine: "supertonic",
    sid,
    name: code,
    gender: code.startsWith("F") ? "female" : "male",
    languages: SUPERTONIC_LANGUAGES
  }));
}

function kokoroVoices(): SpeechVoiceInfo[] {
  const english = KOKORO_ENGLISH.map(
    (code, sid): SpeechVoiceInfo => ({
      id: `kokoro-zh:${sid}`,
      engine: "kokoro-zh",
      sid,
      name: code,
      gender: "female",
      languages: ["en"]
    })
  );
  const chinese = (first: number, count: number, gender: SpeechVoiceGender, mark: string) =>
    Array.from(
      { length: count },
      (_, n): SpeechVoiceInfo => ({
        id: `kokoro-zh:${first + n}`,
        engine: "kokoro-zh",
        sid: first + n,
        name: `zh-${mark}${n + 1}`,
        gender,
        languages: ["zh", "en"]
      })
    );
  return [
    ...english,
    ...chinese(KOKORO_FEMALE_FIRST, KOKORO_FEMALE_COUNT, "female", "F"),
    ...chinese(KOKORO_MALE_FIRST, KOKORO_MALE_COUNT, "male", "M")
  ];
}

const CATALOG: readonly SpeechVoiceInfo[] = [...supertonicVoices(), ...kokoroVoices()];

/** The default voice of each engine (a female preset, like the rest of the plane's defaults). */
const DEFAULT_VOICE_ID: Record<SpeechEngineId, string> = {
  supertonic: "supertonic:F1",
  "kokoro-zh": `kokoro-zh:${KOKORO_FEMALE_FIRST}`
};

export function listSpeechVoices(engine?: SpeechEngineId): readonly SpeechVoiceInfo[] {
  return engine === undefined ? CATALOG : CATALOG.filter((voice) => voice.engine === engine);
}

export function findSpeechVoice(id: string | undefined): SpeechVoiceInfo | undefined {
  return id === undefined ? undefined : CATALOG.find((voice) => voice.id === id);
}

export function defaultSpeechVoice(engine: SpeechEngineId): SpeechVoiceInfo {
  return findSpeechVoice(DEFAULT_VOICE_ID[engine]) as SpeechVoiceInfo;
}

/** The requested voice when it belongs to `engine`, else the engine's default. */
export function resolveSpeechVoice(engine: SpeechEngineId, voiceId?: string): SpeechVoiceInfo {
  const requested = findSpeechVoice(voiceId);
  return requested?.engine === engine ? requested : defaultSpeechVoice(engine);
}
