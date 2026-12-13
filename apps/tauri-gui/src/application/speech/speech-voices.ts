/**
 * How the runtime's voices and the speaking pace read in a picker (the talk footer and the Voice
 * settings): a voice is its name plus the language(s) it speaks. Swift twin: `SpeechVoiceLabel`,
 * `SpeechSpeedOptions`.
 */

import type { SpeechVoice } from "../../domain/speech.js";
import { activeUiLocale, uiText } from "../../i18n/ui-text.js";

/** A voice that speaks more languages than this reads as "multilingual". @provenance design */
const MULTILINGUAL_THRESHOLD = 3;

/** The speeds offered; the runtime clamps to 0.5…2. @provenance contract */
export const SPEED_GRID: readonly number[] = [0.8, 1, 1.2, 1.5];

/** Two speeds this close are one step. @provenance design */
const SPEED_TOLERANCE = 0.005;

function languageName(code: string): string {
  try {
    return new Intl.DisplayNames([activeUiLocale], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function voiceLanguages(voice: SpeechVoice): string {
  if (voice.languages.length > MULTILINGUAL_THRESHOLD) return uiText("talk.voice.multilingual");
  return voice.languages.map(languageName).join(", ");
}

export function voiceLabel(voice: SpeechVoice): string {
  const languages = voiceLanguages(voice);
  return languages === "" ? voice.name : `${voice.name} · ${languages}`;
}

/** The multilingual voices first, then the single-language ones, each group by id. */
export function orderedVoices(voices: readonly SpeechVoice[]): SpeechVoice[] {
  return [...voices].sort((a, b) =>
    a.languages.length !== b.languages.length
      ? b.languages.length - a.languages.length
      : a.id.localeCompare(b.id)
  );
}

/** The voices that can speak `locale` (BCP-47); all of them when the language is unknown. */
export function voicesSpeaking(voices: readonly SpeechVoice[], locale: string): SpeechVoice[] {
  const language = locale.split(/[-_]/u)[0]?.toLowerCase() ?? "";
  const matching = voices.filter((voice) => voice.languages.includes(language));
  return matching.length > 0 ? matching : [...voices];
}

export function speedLabel(speed: number): string {
  return `${new Intl.NumberFormat(activeUiLocale, { maximumFractionDigits: 2 }).format(speed)}×`;
}

/** The grid, plus the stored speed as its own option when it lies between the steps. */
export function speedOptions(current: number): Array<{ value: number; label: string }> {
  const speeds = SPEED_GRID.some((step) => Math.abs(step - current) < SPEED_TOLERANCE)
    ? [...SPEED_GRID]
    : [...SPEED_GRID, current].sort((a, b) => a - b);
  return speeds.map((value) => ({ value, label: speedLabel(value) }));
}

/** The option the stored speed stands for (the grid step it equals, else itself). */
export function speedSelection(speed: number): number {
  return SPEED_GRID.find((step) => Math.abs(step - speed) < SPEED_TOLERANCE) ?? speed;
}
