/**
 * Number tokens for the numeric-claims plane: how a figure is spelled
 * (EN/DE grouping, Swiss apostrophe, any decimal-digit script), what it
 * reads as, and which digit runs are dates rather than figures. Pure and
 * language-neutral.
 */

import { asciiDigits } from "../../utils/text-utils.js";

// Group separators: "." "," thin/no-break space and the Swiss apostrophe (1'234.50).
// Unit: % or any currency sign (\p{Sc}: € $ £ ¥ ₹ ₽ ₩ ₺ ₪ ฿ …) or a common ISO code.
export const NUMBER_RE =
  /(?<![\w.,/-])([-+]?(?:\d{1,3}(?:[.,\u202f\u00a0 '’]\d{3})+|\d+)(?:[.,]\d+)?)(\s?(?:%|\p{Sc}|EUR|USD|CHF))?(?![\w.,]*\d)/gu;
export const DATE_LIKE_RE = /\b\d{1,2}\.\d{1,2}\.\d{2,4}\b|\b\d{4}-\d{2}-\d{2}\b/g;
/** A day and month without a year ("bis 15.10."): a date in an answer, never a figure. */
const DAY_MONTH_RE = /(?<![\d.,])(\d{1,2})\.(\d{1,2})\.(?!\d)/g;
export const UNIT_SUFFIX_RE = /\s?(?:%|\p{Sc}|EUR|USD|CHF)$/u;

/**
 * CJK / Korean numeral multipliers written right after a figure ("1.5億円",
 * "1.2万", "3억 원"): numerals, not words. Without them the claim 1.5 never
 * matched the evidence 150000000 and a correct answer was flagged.
 */
const NUMERAL_MULTIPLIERS: Readonly<Record<string, number>> = {
  千: 1e3,
  천: 1e3,
  万: 1e4,
  萬: 1e4,
  만: 1e4,
  億: 1e8,
  亿: 1e8,
  억: 1e8,
  兆: 1e12,
  조: 1e12
};

/** Multiplier of the numeral directly after offset `end` in `text` (1 when none). */
export function numeralMultiplierAt(text: string, end: number): number {
  return NUMERAL_MULTIPLIERS[text.charAt(end)] ?? 1;
}

export function parseCandidates(raw: string): number[] {
  const core = asciiDigits(raw).replace(/[\u202f\u00a0 '’]/g, "");
  const out = new Set<number>();
  // English: "," thousands, "." decimal.
  const en = Number(core.replace(/,(?=\d{3}(\D|$))/g, ""));
  if (Number.isFinite(en)) out.add(en);
  // German: "." thousands, "," decimal.
  const de = Number(core.replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."));
  if (Number.isFinite(de)) out.add(de);
  return [...out];
}

export function canonical(value: number): string {
  return String(Math.round(value * 1e6) / 1e6);
}

/**
 * The readings a figure can mean as written: "15.180" or "15,180" ends in a
 * 3-digit group, so it is fifteen thousand, never 15.18 — that twin made a
 * one-step result like 15.18 × 1.1 ≈ 17 cover any "17.xyz €" (and "19.000"
 * is nineteen thousand, never 19).
 */
export function writtenValues(raw: string): number[] {
  const values = parseCandidates(raw);
  const bare = raw.replace(UNIT_SUFFIX_RE, "");
  if (!/\d[.,'’\u202f\u00a0 ]\d{3}$/.test(bare)) return values;
  // "19.000" also parses as the English 19.0; the grouped reading keeps every digit.
  const digits = asciiDigits(bare)
    .replace(/\D/g, "")
    .replace(/^0+(?=\d)/, "");
  return values.filter((value) => Number.isInteger(value) && String(Math.abs(value)) === digits);
}

/** Decimals a figure shows ("10,4 %" → 1, "1.300 €" → 0: a 3-digit group is grouping). */
export function shownDecimals(raw: string): number {
  const core = raw.replace(UNIT_SUFFIX_RE, "");
  const decimals = /[.,](\d{1,2})$/.exec(core);
  return decimals && !/[.,]\d{3}$/.test(core) ? decimals[1]!.length : 0;
}

/** Answer text with dates blanked — full dates and day.month without a year. */
export function withoutDates(text: string): string {
  return asciiDigits(text)
    .replace(DATE_LIKE_RE, " ")
    .replace(DAY_MONTH_RE, (match, day: string, month: string) =>
      Number(day) >= 1 && Number(day) <= 31 && Number(month) >= 1 && Number(month) <= 12
        ? " "
        : match
    );
}

/**
 * A comma run that cannot be one grouped figure ("12000,8000" in a CSV line,
 * "4,5,6") is a list: its parts are figures too.
 */
export function listParts(raw: string): string[] {
  const groups = raw.split(",");
  if (groups.length < 2) return [];
  const grouped = groups.slice(1).every((group) => /^\d{3}(?:\.\d+)?$/.test(group));
  return grouped ? [] : groups.filter((group) => /\d/.test(group));
}

export interface NumberToken {
  raw: string;
  values: number[];
  percent: boolean;
  /** Offset in the text the token was read from. */
  index: number;
}

/** Every figure a text writes, any size (dates blanked first). */
export function numberTokens(text: string): NumberToken[] {
  const tokens: NumberToken[] = [];
  for (const match of withoutDates(text).matchAll(NUMBER_RE)) {
    const values = writtenValues(match[1]!);
    if (values.length)
      tokens.push({
        raw: match[1]!,
        values,
        percent: (match[2] ?? "").trim() === "%",
        index: match.index ?? 0
      });
  }
  return tokens;
}
