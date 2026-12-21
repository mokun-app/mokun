/**
 * The one door every imported string passes: hidden characters out, harness
 * control markers defanged, secrets masked. Adapters call these and never
 * touch raw export text themselves.
 */
import { neutralizeControlMarkers } from "../agent/provenance/control-marker-neutralizer.js";
import { stripHiddenText } from "../agent/provenance/hidden-text-sanitizer.js";
import { redactSecretText } from "../replay/redaction.js";
import { asRecord } from "../utils/unknown-record.js";

/** Hidden characters removed and control markers neutralized; line breaks are normalized. */
export function cleanImportText(text: string): string {
  return neutralizeControlMarkers(stripHiddenText(text).text.replace(/\r\n?/g, "\n"));
}

/** The cleaned text with secrets masked, and whether masking changed it. */
export function cleanAndMask(text: string): { text: string; secret: boolean } {
  const cleaned = cleanImportText(text);
  const masked = redactSecretText(cleaned);
  return { text: masked, secret: masked !== cleaned };
}

/** A non-empty trimmed string, else undefined. */
export function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

/** Seconds below this are epoch seconds, above it milliseconds (year 5138 vs 1973). @provenance derived */
const EPOCH_SECONDS_LIMIT = 100_000_000_000;

/** Epoch milliseconds from epoch seconds / milliseconds (number or numeric string) or an ISO string. */
export function toEpochMs(value: unknown): number | undefined {
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
    return toEpochMs(Number(value));
  }
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return Math.round(value < EPOCH_SECONDS_LIMIT ? value * 1000 : value);
  }
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/** Piece types whose words belong to the message; a voice message carries its transcript. */
const TEXT_PIECES = new Set([
  "text",
  "multimodal_text",
  "input_text",
  "output_text",
  "audio_transcription"
]);

/** Text of a message body: a string, `{text}`, `{parts}` or an array of such pieces; non-text pieces are skipped. */
export function textOfContent(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value
      .map(textOfContent)
      .filter((piece) => piece.trim() !== "")
      .join("\n\n");
  }
  const record = asRecord(value);
  if (!record) return "";
  const type = record.type ?? record.content_type;
  if (typeof type === "string" && !TEXT_PIECES.has(type)) return "";
  if (Array.isArray(record.parts)) return textOfContent(record.parts);
  if (Array.isArray(record.content)) return textOfContent(record.content);
  if (typeof record.text === "string") return record.text;
  const wrapped = asRecord(record.text)?.value;
  return typeof wrapped === "string" ? wrapped : "";
}

/** What a turn shows: its words, or the names of its files when it was only files, so an answer keeps its question. */
export function textOrNames(text: string, names: readonly string[]): string {
  return text.trim() || names.map((name) => `[${name}]`).join(" ");
}

/** The records of a list; anything else in it is dropped. */
export function recordsOf(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return (value as unknown[]).map(asRecord).filter((record) => record !== undefined);
}

/** A conversation title: cleaned, one line, bounded. */
export function cleanTitle(value: unknown, fallback: string): string {
  const text = cleanImportText(typeof value === "string" ? value : "")
    .replace(/\s*\n\s*/g, " ")
    .trim();
  return text || fallback;
}

/** An id that is safe to use as a key: the source's own, else a positional one. */
export function sourceId(value: unknown, fallback: string): string {
  return nonEmptyString(value) ?? fallback;
}
