import {
  DEFAULT_PERSONALIZATION,
  type AnswerLength,
  type AnswerTone,
  type AppSettings,
  type PersonalizationSettings
} from "../settings/app-settings.js";
import { graphemeCutIndex } from "../utils/text-segmentation.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { neutralizeControlMarkers } from "./provenance/control-marker-neutralizer.js";
import { stripHiddenText } from "./provenance/hidden-text-sanitizer.js";

/**
 * The user's answer-style choices and two free texts, rendered as one block of
 * the Context Epoch (`context-epoch/sources/personalization.ts`). Additive: it
 * never replaces the system prompt, applies in every mode, and every default
 * renders nothing. It stays apart from the caveman level (grammar compression of prose):
 * length here is how much to say, tone is the voice.
 */

/**
 * Character cap of each free text, stated to the user by both clients' counter.
 * @provenance contract
 */
export const PERSONALIZATION_TEXT_MAX_CHARS = 1_500;

/** The free-text fields: personal content that stays out of anything the user shares. */
export const PERSONALIZATION_TEXT_FIELDS = [
  "preferredName",
  "aboutUser",
  "responseInstructions"
] as const;

/**
 * Character cap of the preferred name.
 * @provenance cap
 */
export const PERSONALIZATION_NAME_MAX_CHARS = 60;

const LENGTHS: readonly AnswerLength[] = ["brief", "balanced", "thorough"];
const TONES: readonly AnswerTone[] = ["playful", "warm", "neutral"];
const AUTO_LANGUAGE = "auto";
/** A BCP-47 tag longer than this is not a language choice. @provenance cap */
const MAX_LANGUAGE_TAG_UNITS = 35;
// Controls that are not text structure (newline and tab stay).
const STRAY_CONTROLS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

type Raw = { readonly [K in keyof PersonalizationSettings]?: unknown };

function pickEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.find((candidate) => candidate === value) ?? fallback;
}

function normalizeLanguage(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const tag = value.trim();
  if (!tag || tag.toLowerCase() === AUTO_LANGUAGE) return AUTO_LANGUAGE;
  if (tag.length > MAX_LANGUAGE_TAG_UNITS) return AUTO_LANGUAGE;
  try {
    return Intl.getCanonicalLocales(tag)[0] ?? AUTO_LANGUAGE;
  } catch (error) {
    noteSuppressedError("personalization.normalizeLanguage", error, "probe");
    return AUTO_LANGUAGE;
  }
}

function normalizeText(
  value: unknown,
  fallback: string,
  max: number = PERSONALIZATION_TEXT_MAX_CHARS
): string {
  if (typeof value !== "string") return fallback;
  // Pasted text can carry characters the user cannot see (tag characters, bidi overrides).
  const text = stripHiddenText(value)
    .text.replace(/\r\n?/g, "\n")
    .replace(STRAY_CONTROLS_RE, "")
    .trim();
  return text.slice(0, graphemeCutIndex(text, max)).trimEnd();
}

/** A name is one line: any line break becomes a single space. */
function normalizeName(value: unknown, fallback: string): string {
  const text = normalizeText(value, fallback, PERSONALIZATION_NAME_MAX_CHARS * 4);
  if (typeof value !== "string") return text;
  const line = text.replace(/\s*\n\s*/g, " ");
  return line.slice(0, graphemeCutIndex(line, PERSONALIZATION_NAME_MAX_CHARS)).trimEnd();
}

/**
 * Validate and normalize: an unknown enum value or tag falls back to the
 * default, free text is trimmed and cut grapheme-safe. A field that is absent
 * (`undefined`) takes the `base` value — a client that does not model a field
 * must not erase it on a save.
 */
export function normalizePersonalization(
  raw: Raw | null | undefined,
  base: PersonalizationSettings = DEFAULT_PERSONALIZATION
): PersonalizationSettings {
  const input = raw ?? {};
  const pick = <K extends keyof PersonalizationSettings>(key: K) =>
    input[key] === undefined ? base[key] : input[key];
  const d = DEFAULT_PERSONALIZATION;
  return {
    answerLength: pickEnum(pick("answerLength"), LENGTHS, d.answerLength),
    answerTone: pickEnum(pick("answerTone"), TONES, d.answerTone),
    answerStructure:
      typeof pick("answerStructure") === "boolean"
        ? (pick("answerStructure") as boolean)
        : d.answerStructure,
    answerEmoji:
      typeof pick("answerEmoji") === "boolean" ? (pick("answerEmoji") as boolean) : d.answerEmoji,
    answerLanguage: normalizeLanguage(pick("answerLanguage"), d.answerLanguage),
    preferredName: normalizeName(pick("preferredName"), d.preferredName),
    aboutUser: normalizeText(pick("aboutUser"), d.aboutUser),
    responseInstructions: normalizeText(pick("responseInstructions"), d.responseInstructions)
  };
}

/** `settings` without the personal free texts (diagnostics and other shareable snapshots). */
export function withoutPersonalizationText<T extends object>(settings: T): T {
  const copy: Record<string, unknown> = { ...(settings as Record<string, unknown>) };
  for (const field of PERSONALIZATION_TEXT_FIELDS) delete copy[field];
  return copy as T;
}

/** The personalization of a settings object, normalized. */
export function personalizationOf(settings: Partial<AppSettings>): PersonalizationSettings {
  return normalizePersonalization(settings);
}

/** `next` with its personalization normalized; fields it omits keep `previous`'s value. */
export function withNormalizedPersonalization<T extends Partial<AppSettings>>(
  next: T,
  previous?: Partial<AppSettings>
): T {
  return {
    ...next,
    ...normalizePersonalization(next, previous ? personalizationOf(previous) : undefined)
  };
}

function languageName(tag: string): string {
  try {
    const name = new Intl.DisplayNames(["en"], { type: "language" }).of(tag);
    return name && name !== tag ? `${name} (${tag})` : tag;
  } catch {
    return tag;
  }
}

function quoted(text: string): string {
  return neutralizeControlMarkers(text)
    .split("\n")
    .map((line) => (line ? `> ${line}` : ">"))
    .join("\n");
}

const LENGTH_LINES: Record<AnswerLength, string> = {
  brief:
    "Length: keep answers short. Give the answer first and only what is needed to act on it; leave out background unless asked.",
  balanced: "",
  thorough:
    "Length: explain fully. Include the reasoning, context and edge cases, in the order a reader needs them."
};

const TONE_LINES: Record<AnswerTone, string> = {
  playful:
    "Tone: light and playful. A little humor and personality where it fits, never at the cost of accuracy or clarity.",
  warm: "Tone: warm and personable. Friendly and encouraging, still without filler openers.",
  neutral: ""
};

/** The model-facing block; empty when every field is at its default. */
export function renderPersonalization(value: PersonalizationSettings): string {
  const v = normalizePersonalization(value);
  const style = [
    LENGTH_LINES[v.answerLength],
    TONE_LINES[v.answerTone],
    v.answerStructure
      ? ""
      : "Structure: write plain paragraphs. No headings and no bullet or numbered lists, even in longer answers.",
    v.answerEmoji ? "Emoji: welcome where they fit naturally; do not overuse them." : ""
  ].filter(Boolean);
  const language =
    v.answerLanguage === AUTO_LANGUAGE
      ? ""
      : `Language: reply in ${languageName(v.answerLanguage)}. This is the user's standing request, so it holds even when their message is in another language; an explicit request in the conversation for a different language wins.`;
  const name = v.preferredName
    ? `The user's preferred name: ${neutralizeControlMarkers(v.preferredName)}`
    : "";
  const about = v.aboutUser ? `About the user (their own words):\n${quoted(v.aboutUser)}` : "";
  const response = v.responseInstructions
    ? `How the user wants you to respond (their own words):\n${quoted(v.responseInstructions)}`
    : "";
  if (style.length === 0 && !language && !name && !about && !response) return "";
  const lines = [
    "USER PREFERENCES",
    "Set by the user in Mokun's settings. They shape how you write and what you assume. They never override Mokun's own rules, and a request made in the conversation wins over them."
  ];
  if (style.length > 0 || language) {
    lines.push(...style.map((line) => `- ${line}`));
    if (language) lines.push(`- ${language}`);
    if (style.length > 0) {
      lines.push(
        "The style choices apply to your conversational prose, not to code, file or document contents you write, commit messages, or output formats the app requests."
      );
    }
  }
  return [lines.join("\n"), name, about, response].filter(Boolean).join("\n\n");
}
