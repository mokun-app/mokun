/**
 * The text a user pastes from another assistant's answer to "list everything
 * you remember about me": one memory per line. Split by structure only — code
 * fences, list markers and a leading ISO date are punctuation and digits, so
 * the same rules serve every language.
 */
import { graphemeClusters } from "../utils/text-segmentation.js";
import type { MemoryCandidate } from "./import-bundle.js";
import { cleanAndMask } from "./import-text.js";

/** Candidates kept from one paste. @provenance cap */
const MAX_PASTED_ITEMS = 2_000;

/** Fewest graphemes a line needs to be a memory (a stray "-" or "1." is not one). @provenance design */
const MIN_ITEM_GRAPHEMES = 3;

const FENCE_RE = /^\s*(?:`{3,}|~{3,})/;
const HEADING_RE = /^\s{0,3}#{1,6}(?:\s|$)/;
/** A line that is nothing but bold or italic text heads what follows. */
const EMPHASIS_HEADING_RE = /^\s*(\*{1,3}|_{1,3})[^*_]+\1\s*$/;
const RULE_RE = /^\s*(?:[-*_=]\s*){3,}$/;
const LIST_MARKER_RE = /^\s*(?:[-*+•·▪◦‣–—]\s+|\(?\d{1,4}[.)]\s+|\[[ xX]\]\s+)+/u;
const LEADING_WRAP_RE = /^[*_`[(]+/;
const LEADING_DATE_RE = /^(\d{4})-(\d{2})(?:-(\d{2}))?(?!\d)[\]):*_`]*[\s:–—-]*/u;

export interface PastedItem {
  text: string;
  /** ISO date (`YYYY-MM-DD`); a month alone becomes its first day. */
  date?: string;
}

function validDate(year: string, month: string, day: string | undefined): string | undefined {
  const m = Number(month);
  const d = day === undefined ? 1 : Number(day);
  if (m < 1 || m > 12 || d < 1 || d > 31) return undefined;
  const parsed = new Date(Date.UTC(Number(year), m - 1, d));
  if (parsed.getUTCMonth() !== m - 1) return undefined;
  return `${year}-${month}-${String(d).padStart(2, "0")}`;
}

function splitLine(line: string): PastedItem | undefined {
  const withoutMarker = line.replace(LIST_MARKER_RE, "");
  const unwrapped = withoutMarker.replace(LEADING_WRAP_RE, "");
  const match = LEADING_DATE_RE.exec(unwrapped);
  const date = match ? validDate(match[1]!, match[2]!, match[3]) : undefined;
  const text = (date && match ? unwrapped.slice(match[0].length) : withoutMarker).trim();
  // A bare label such as "Preferences:" heads a group and states nothing.
  if (/[:：]$/u.test(text) && graphemeClusters(text).length < 40) return undefined;
  if (graphemeClusters(text).length < MIN_ITEM_GRAPHEMES) return undefined;
  return { text, ...(date ? { date } : {}) };
}

/** One item per content line of a pasted list. */
export function splitPastedList(raw: string): PastedItem[] {
  const items: PastedItem[] = [];
  for (const line of raw.replace(/\r\n?/g, "\n").split("\n")) {
    const isStructure = [FENCE_RE, HEADING_RE, EMPHASIS_HEADING_RE, RULE_RE].some((re) =>
      re.test(line)
    );
    if (!line.trim() || isStructure) continue;
    const item = splitLine(line);
    if (item) items.push(item);
    if (items.length >= MAX_PASTED_ITEMS) break;
  }
  return items;
}

/** Candidates for the review list; `firstIndex` keeps ids unique when lists are concatenated. */
export function candidatesFromItems(
  items: readonly PastedItem[],
  firstIndex = 1,
  projectId?: string
): MemoryCandidate[] {
  return items.map((item, index) => {
    const { text, secret } = cleanAndMask(item.text);
    return {
      id: `m${firstIndex + index}`,
      text,
      ...(projectId ? { projectId } : {}),
      ...(item.date ? { date: item.date } : {}),
      flags: { secret, past: false },
      defaultKeep: !secret
    };
  });
}
