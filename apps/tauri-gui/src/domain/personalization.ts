/**
 * Answer personalization as the runtime stores it (`AppSettings.answer*`,
 * `aboutUser`, `responseInstructions`). A lenient decode: an older runtime
 * without the fields yields `null` / empty values and every write stays an
 * additive patch. The client never carries defaults of its own — a field the
 * runtime did not send shows no pick.
 */

import { isRecord } from "./is-record.js";

export const ANSWER_LENGTHS = ["brief", "balanced", "thorough"] as const;
export const ANSWER_TONES = ["playful", "warm", "neutral"] as const;
export const TERSE_LEVELS = ["off", "lite", "full", "ultra"] as const;
export type AnswerLength = (typeof ANSWER_LENGTHS)[number];
export type TerseLevel = (typeof TERSE_LEVELS)[number];
export type AnswerTone = (typeof ANSWER_TONES)[number];

/** @provenance contract — the runtime caps both free-text fields at this many UTF-16 units. */
export const PERSONALIZATION_TEXT_LIMIT = 1500;

/** @provenance contract — the runtime caps the preferred name at this many characters (the field stops typing at the same count). */
export const PREFERRED_NAME_LIMIT = 60;

export const ANSWER_LANGUAGE_AUTO = "auto";

export interface Personalization {
  length: AnswerLength | null;
  tone: AnswerTone | null;
  structure: boolean | null;
  emoji: boolean | null;
  /** `auto` follows the user's language; otherwise a BCP-47 tag. */
  language: string;
  /** What Mokun calls the user; empty until set. */
  preferredName: string;
  aboutUser: string;
  responseInstructions: string;
  /** How tersely answers are worded (`cavemanLevel`); null while the runtime has not said. */
  terse: TerseLevel | null;
}

export type PersonalizationPatch = Partial<Personalization>;

function oneOf<T extends string>(options: readonly T[], value: unknown): T | null {
  return typeof value === "string" && (options as readonly string[]).includes(value)
    ? (value as T)
    : null;
}

export function readPersonalization(settings: unknown): Personalization {
  const record = isRecord(settings) ? settings : {};
  const language = record.answerLanguage;
  return {
    length: oneOf(ANSWER_LENGTHS, record.answerLength),
    tone: oneOf(ANSWER_TONES, record.answerTone),
    structure: typeof record.answerStructure === "boolean" ? record.answerStructure : null,
    emoji: typeof record.answerEmoji === "boolean" ? record.answerEmoji : null,
    language: typeof language === "string" && language.trim() ? language.trim() : "auto",
    preferredName: typeof record.preferredName === "string" ? record.preferredName.trim() : "",
    aboutUser: typeof record.aboutUser === "string" ? record.aboutUser : "",
    responseInstructions:
      typeof record.responseInstructions === "string" ? record.responseInstructions : "",
    terse: oneOf(TERSE_LEVELS, record.cavemanLevel)
  };
}

/** The runtime fields this feature added; `terse` is an older setting and not one of them. */
const ANSWER_KEYS = {
  length: "answerLength",
  tone: "answerTone",
  structure: "answerStructure",
  emoji: "answerEmoji",
  language: "answerLanguage",
  preferredName: "preferredName",
  aboutUser: "aboutUser",
  responseInstructions: "responseInstructions"
} as const;
const WIRE_KEYS = { ...ANSWER_KEYS, terse: "cavemanLevel" } as const;

/** The settings record with `patch` folded in; unrelated keys ride along untouched. */
export function applyPersonalization(
  settings: Record<string, unknown>,
  patch: PersonalizationPatch
): Record<string, unknown> {
  const next = { ...settings };
  for (const key of Object.keys(patch) as Array<keyof Personalization>) {
    const value = patch[key];
    if (value === undefined || value === null) continue;
    next[WIRE_KEYS[key]] =
      typeof value === "string" && (key === "aboutUser" || key === "responseInstructions")
        ? value.slice(0, PERSONALIZATION_TEXT_LIMIT)
        : value;
  }
  return next;
}

/** Whether the runtime knows the fields at all (any one present). */
export function personalizationSupported(settings: unknown): boolean {
  return isRecord(settings) && Object.values(ANSWER_KEYS).some((key) => key in settings);
}
