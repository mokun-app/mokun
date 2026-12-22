/**
 * Excel number-format codes → display text (the subset real workbooks use:
 * General, fixed decimals, thousands, percent, currency, scientific, text and
 * date/time codes). Formats are stored locale-invariant in the file, so the
 * output uses invariant separators (`13,800.00 €`); the raw value always
 * travels alongside the display text.
 */

import { noteSuppressedError } from "../../../utils/unknown-error.js";
import { trimTrailing } from "../../../utils/char-trim.js";

const BUILTIN_FORMATS: Record<number, string> = {
  0: "General",
  1: "0",
  2: "0.00",
  3: "#,##0",
  4: "#,##0.00",
  9: "0%",
  10: "0.00%",
  11: "0.00E+00",
  12: "# ?/?",
  13: "# ??/??",
  14: "mm-dd-yy",
  15: "d-mmm-yy",
  16: "d-mmm",
  17: "mmm-yy",
  18: "h:mm AM/PM",
  19: "h:mm:ss AM/PM",
  20: "h:mm",
  21: "h:mm:ss",
  22: "m/d/yy h:mm",
  37: "#,##0 ;(#,##0)",
  38: "#,##0 ;[Red](#,##0)",
  39: "#,##0.00;(#,##0.00)",
  40: "#,##0.00;[Red](#,##0.00)",
  45: "mm:ss",
  46: "[h]:mm:ss",
  47: "mmss.0",
  48: "##0.0E+0",
  49: "@",
  // East Asian locale-dependent built-ins (ECMA-376 18.8.30): dates and times
  // in ja/zh/ko workbooks. Rendered invariant, like every other format here —
  // without them these cells render as bare serial numbers.
  ...Object.fromEntries(
    [27, 28, 29, 30, 31, 34, 35, 36, 50, 51, 52, 53, 54, 57, 58].map((id) => [id, "yyyy-mm-dd"])
  ),
  32: "h:mm",
  33: "h:mm:ss",
  55: "h:mm",
  56: "h:mm:ss"
};

/** Windows LCIDs that `[$-407]`-style locale tags carry → BCP 47 (an id table, not words). */
const LCID_LOCALES: Record<number, string> = {
  0x0401: "ar-SA",
  0x0404: "zh-TW",
  0x0405: "cs-CZ",
  0x0406: "da-DK",
  0x0407: "de-DE",
  0x0408: "el-GR",
  0x0409: "en-US",
  0x040b: "fi-FI",
  0x040c: "fr-FR",
  0x040d: "he-IL",
  0x040e: "hu-HU",
  0x0410: "it-IT",
  0x0411: "ja-JP",
  0x0412: "ko-KR",
  0x0413: "nl-NL",
  0x0414: "nb-NO",
  0x0415: "pl-PL",
  0x0416: "pt-BR",
  0x0418: "ro-RO",
  0x0419: "ru-RU",
  0x041d: "sv-SE",
  0x041e: "th-TH",
  0x041f: "tr-TR",
  0x0421: "id-ID",
  0x0422: "uk-UA",
  0x0429: "fa-IR",
  0x042a: "vi-VN",
  0x0439: "hi-IN",
  0x0804: "zh-CN",
  0x0807: "de-CH",
  0x0809: "en-GB",
  0x080a: "es-MX",
  0x0816: "pt-PT",
  0x0c04: "zh-HK",
  0x0c07: "de-AT",
  0x0c0a: "es-ES"
};

/**
 * Locale of a format's `[$-407]` / `[$€-de-DE]` tag for month and weekday
 * names (Intl, any language); untagged codes keep Excel's invariant English.
 */
function formatLocale(numFmt: string): string {
  const tag = /\[\$[^\]-]*-([^\]]+)\]/.exec(numFmt)?.[1]?.trim();
  if (tag && /^[0-9a-f]+$/i.test(tag)) {
    return LCID_LOCALES[Number.parseInt(tag, 16) & 0xffff] ?? "en-US";
  }
  if (tag) {
    try {
      return Intl.getCanonicalLocales(tag)[0] ?? "en-US";
    } catch (error) {
      noteSuppressedError("xlsx-number-format.formatLocale", error, "probe");
      return "en-US"; // not a BCP 47 tag (e.g. a system-format marker)
    }
  }
  return "en-US";
}

export function resolveNumFmt(numFmt: string | number | undefined): string {
  if (typeof numFmt === "number") return BUILTIN_FORMATS[numFmt] ?? "General";
  return numFmt?.trim() || "General";
}

/** Strip quoted literals, escapes and bracket codes for token inspection. */
function formatSkeleton(section: string): string {
  return section
    .replace(/"[^"]*"/g, "")
    .replace(/\\./g, "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/_./g, "")
    .replace(/\*./g, "");
}

export function isDateFormat(numFmt: string): boolean {
  const skeleton = formatSkeleton(numFmt.split(";")[0] ?? "").toLowerCase();
  if (/[0#?]/.test(skeleton) && !/[dy]/.test(skeleton)) return false;
  return /[dmyhs]/.test(skeleton);
}

function pad(n: number, width = 2): string {
  return String(n).padStart(width, "0");
}

/** Format a Date (treated as UTC wall time — how exceljs materializes serials). */
export function formatDateCode(date: Date, numFmt: string): string {
  if (Number.isNaN(date.getTime())) return "";
  const locale = formatLocale(numFmt);
  const name = (part: "month" | "weekday", style: "long" | "short") =>
    date.toLocaleDateString(locale, { [part]: style, timeZone: "UTC" });
  const section = (numFmt.split(";")[0] ?? "").replace(/\[[^\]]*\]/g, "");
  const tokens =
    section.match(
      /"[^"]*"|\\.|yyyy|yy|mmmm|mmm|mm|m|dddd|ddd|dd|d|hh|h|ss|s|AM\/PM|A\/P|\.0+|./gi
    ) ?? [];
  const hasAmPm = tokens.some((t) => /^(AM\/PM|A\/P)$/i.test(t));
  const y = date.getUTCFullYear();
  const mo = date.getUTCMonth();
  const d = date.getUTCDate();
  const h = date.getUTCHours();
  const mi = date.getUTCMinutes();
  const s = date.getUTCSeconds();
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    const lower = token.toLowerCase();
    const prev = tokens
      .slice(0, i)
      .reverse()
      .find((t) => /^[hs]/i.test(t) || /^[dmy]/i.test(t));
    const next = tokens.slice(i + 1).find((t) => /^[hs]/i.test(t) || /^[dmy]/i.test(t));
    const minuteContext = Boolean((prev && /^h/i.test(prev)) || (next && /^s/i.test(next)));
    if (token.startsWith('"')) out.push(token.slice(1, -1));
    else if (token.startsWith("\\")) out.push(token.slice(1));
    else if (lower === "yyyy") out.push(String(y));
    else if (lower === "yy") out.push(pad(y % 100));
    else if (lower === "mmmm") out.push(name("month", "long"));
    else if (lower === "mmm") out.push(name("month", "short"));
    else if (lower === "mm") out.push(minuteContext ? pad(mi) : pad(mo + 1));
    else if (lower === "m") out.push(minuteContext ? String(mi) : String(mo + 1));
    else if (lower === "dddd") out.push(name("weekday", "long"));
    else if (lower === "ddd") out.push(name("weekday", "short"));
    else if (lower === "dd") out.push(pad(d));
    else if (lower === "d") out.push(String(d));
    else if (lower === "hh") out.push(pad(hasAmPm ? ((h + 11) % 12) + 1 : h));
    else if (lower === "h") out.push(String(hasAmPm ? ((h + 11) % 12) + 1 : h));
    else if (lower === "ss") out.push(pad(s));
    else if (lower === "s") out.push(String(s));
    else if (/^am\/pm$/i.test(token)) out.push(h < 12 ? "AM" : "PM");
    else if (/^a\/p$/i.test(token)) out.push(h < 12 ? "A" : "P");
    else if (/^\.0+$/.test(token)) {
      const ms = date.getUTCMilliseconds() / 1000;
      out.push(ms.toFixed(token.length - 1).slice(1));
    } else out.push(token);
  }
  return out.join("");
}

function groupThousands(integer: string): string {
  return integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** Literal text of a format fragment (currency symbols, units, parentheses). */
function literalText(text: string): string {
  return (text.match(/"[^"]*"|\\.|\[[^\]]*\]|_.|\*.|./g) ?? [])
    .map((part) => {
      if (part.startsWith('"')) return part.slice(1, -1);
      if (part.startsWith("\\")) return part.slice(1);
      if (part.startsWith("[$")) return part.slice(2, -1).split("-")[0] ?? "";
      if (part.startsWith("[")) return "";
      if (part.startsWith("_")) return " ";
      if (part.startsWith("*")) return "";
      if (/[0#?.,%]/.test(part)) return "";
      if (/^[eE]$/.test(part)) return "";
      return part;
    })
    .join("");
}

/** Literal prefix/suffix around the digit placeholders of a numeric section. */
function literalParts(section: string): { prefix: string; suffix: string } {
  const bare = section.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, (m) => "\u0000".repeat(m.length));
  const firstDigit = bare.search(/[0#?]/);
  if (firstDigit < 0) return { prefix: literalText(section).trim(), suffix: "" };
  let lastDigit = firstDigit;
  for (let i = bare.length - 1; i >= 0; i--) {
    if (/[0#?]/.test(bare[i]!)) {
      lastDigit = i;
      break;
    }
  }
  return {
    prefix: literalText(section.slice(0, firstDigit)).replace(/^\s+/, ""),
    suffix: literalText(section.slice(lastDigit + 1)).trimEnd()
  };
}

function formatNumberSection(value: number, section: string): string {
  const skeleton = formatSkeleton(section);
  if (skeleton.includes("@")) return String(value);
  const percent = skeleton.includes("%");
  const scaled = percent ? value * 100 : value;
  const scientific = /E[+-]/i.test(skeleton);
  const decimalPart = /\.([0#?]+)/.exec(skeleton)?.[1] ?? "";
  const decimals = decimalPart.length;
  let body: string;
  if (scientific) {
    body = scaled.toExponential(decimals).replace("e", "E").replace(/E(\d)/, "E+$1");
  } else {
    const fixed = Math.abs(scaled).toFixed(decimals);
    const [integer = "0", fraction] = fixed.split(".");
    const grouped = /[0#?],[0#?]/.test(skeleton) ? groupThousands(integer) : integer;
    const trimmedFraction =
      fraction && /#/.test(decimalPart) ? trimTrailing(fraction, "0") : fraction;
    body = trimmedFraction ? `${grouped}.${trimmedFraction}` : grouped;
  }
  const { prefix, suffix } = literalParts(section);
  return `${prefix}${body}${percent ? "%" : ""}${suffix}`;
}

/** General: up to 15 significant digits, no trailing zeros. */
export function formatGeneral(value: number): string {
  if (!Number.isFinite(value)) return String(value);
  if (Number.isInteger(value) && Math.abs(value) < 1e15) return String(value);
  return String(Number(value.toPrecision(15)));
}

/** Display text for a numeric cell under `numFmt`. */
export function formatNumberCode(value: number, rawFmt: string | number | undefined): string {
  const numFmt = resolveNumFmt(rawFmt);
  if (/^general$/i.test(numFmt)) return formatGeneral(value);
  const sections = numFmt.split(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/);
  if (value < 0 && sections[1] !== undefined) {
    // An explicit negative section formats the absolute value.
    return formatNumberSection(Math.abs(value), sections[1]);
  }
  if (value === 0 && sections[2] !== undefined) return formatNumberSection(0, sections[2]);
  const text = formatNumberSection(Math.abs(value), sections[0]!);
  return value < 0 ? `-${text}` : text;
}
