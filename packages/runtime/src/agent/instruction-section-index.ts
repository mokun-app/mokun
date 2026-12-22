import { truncate } from "../utils/text-utils.js";

/** Most not-inlined sections listed by name; the rest collapse into one range. @provenance cap */
const MAX_INDEX_ENTRIES = 40;
/** Longest heading text shown in the index. @provenance cap */
const MAX_HEADING_CHARS = 100;

interface Section {
  /** Zero-based first line. */
  start: number;
  /** Heading text, `""` for text before the first heading. */
  title: string;
}

const ATX_HEADING_RE = /^ {0,3}#{1,6}(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})/;

/** Section starts: the opening text (when present) and every ATX heading outside a fenced block. */
function sectionsOf(lines: readonly string[]): Section[] {
  const sections: Section[] = [];
  let fence: string | undefined;
  lines.forEach((line, index) => {
    const fenceMatch = FENCE_RE.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1]!;
      if (fence === undefined) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = undefined;
      return;
    }
    if (fence !== undefined) return;
    const heading = ATX_HEADING_RE.exec(line);
    if (heading) sections.push({ start: index, title: (heading[1] ?? "").trim() });
  });
  if (sections[0]?.start !== 0) sections.unshift({ start: 0, title: "" });
  return sections;
}

function charsOf(lines: readonly string[], from: number, to: number): number {
  let total = 0;
  for (let i = from; i < to; i++) total += lines[i]!.length + 1;
  return Math.max(0, total - 1);
}

interface IndexEntry {
  from: number;
  to: number;
  label: string;
}

function renderIndex(entries: readonly IndexEntry[], readPath: string, lineOffset: number): string {
  const range = (e: IndexEntry): string => `${e.from + 1 + lineOffset}-${e.to + lineOffset}`;
  const shown = entries.slice(0, MAX_INDEX_ENTRIES);
  const rest = entries.slice(MAX_INDEX_ENTRIES);
  const rows = shown.map((e) => `- lines ${range(e)}: ${e.label}`);
  if (rest.length > 0) {
    const span = { from: rest[0]!.from, to: rest[rest.length - 1]!.to, label: "" };
    rows.push(`- lines ${range(span)}: ${rest.length} more sections`);
  }
  return [
    `Not inlined above. Read the matching line range of \`${readPath}\` with workspace_read when the task touches it:`,
    ...rows
  ].join("\n");
}

/**
 * Bounds one instruction file body. Under the bound the text is returned
 * unchanged. Over it, whole sections are inlined from the top (cut at a heading;
 * a first section that alone exceeds the bound is cut at a line), followed by a
 * one-level index of the rest with line ranges for `workspace_read`.
 * `lineOffset` is the number of file lines dropped before `text` (leading blanks).
 */
export function boundInstructionBody(
  text: string,
  maxChars: number,
  readPath: string,
  lineOffset = 0
): string {
  if (text.length <= maxChars) return text;
  const lines = text.split("\n");
  const sections = sectionsOf(lines);
  const endOf = (i: number): number => sections[i + 1]?.start ?? lines.length;

  let kept = 0;
  while (kept < sections.length && charsOf(lines, 0, endOf(kept)) <= maxChars) kept++;

  const entries: IndexEntry[] = [];
  let inlinedLines = kept < sections.length ? sections[kept]!.start : lines.length;
  let inlined: string;
  if (kept === 0) {
    let fit = 0;
    while (fit < endOf(0) && charsOf(lines, 0, fit + 1) <= maxChars) fit++;
    inlinedLines = fit;
    inlined = fit > 0 ? lines.slice(0, fit).join("\n") : truncate(text, maxChars, "");
    if (fit < endOf(0)) {
      const title = sections[0]!.title;
      entries.push({
        from: fit,
        to: endOf(0),
        label: title
          ? `rest of "${truncate(title, MAX_HEADING_CHARS, "…")}"`
          : "rest of the opening text"
      });
    }
  } else {
    inlined = lines.slice(0, inlinedLines).join("\n").trimEnd();
  }
  for (let i = Math.max(kept, 1); i < sections.length; i++) {
    entries.push({
      from: sections[i]!.start,
      to: endOf(i),
      label: truncate(sections[i]!.title, MAX_HEADING_CHARS, "…") || "(untitled heading)"
    });
  }

  const marker = `[… truncated — file exceeds ${maxChars} chars]`;
  return `${inlined}\n\n${marker}\n${renderIndex(entries, readPath, lineOffset)}`;
}
