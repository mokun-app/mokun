/**
 * Display digest of a context bridge: the headed bullet sections a client
 * draws on the "Context compacted" row, so no client parses the markdown.
 * Display only — the bridge text the model sees is never rewritten.
 */
import type { CompactionDigestSection } from "../../contracts/compaction-checkpoint-types.js";
import {
  BRIDGE_EMPTY_MARKER,
  BRIDGE_UNKNOWN_MARKER,
  FIDELITY_ANCHORS_SECTION,
  RELEVANT_FILES_SECTION,
  TOOL_RECEIPTS_SECTION
} from "../orchestrator/context-bridge-render.js";
import { foldForMatch } from "../../utils/text-segmentation.js";
import { trimTrailing } from "../../utils/char-trim.js";

const HEADING_RE = /^#{2,3}\s+([\s\S]*)$/;
const BULLET_RE = /^(\s*)[-*]\s+(.*)$/;

const EMPTY_MARKERS: ReadonlySet<string> = new Set([BRIDGE_EMPTY_MARKER, BRIDGE_UNKNOWN_MARKER]);

const IDENTIFIER_SECTIONS: ReadonlySet<string> = new Set([
  RELEVANT_FILES_SECTION,
  TOOL_RECEIPTS_SECTION,
  FIDELITY_ANCHORS_SECTION
]);

interface RawSection {
  heading: string;
  items: string[];
}

/** A heading line's text without its closing `#` run and the white space around it. */
function headingText(raw: string): string {
  return trimTrailing(raw.trimEnd(), "#").trimEnd();
}

function splitSections(summary: string): RawSection[] {
  const sections: RawSection[] = [{ heading: "", items: [] }];
  let continuable = false;
  for (const line of summary.split("\n")) {
    const current = sections[sections.length - 1]!;
    const heading = HEADING_RE.exec(line);
    if (heading) {
      sections.push({ heading: headingText(heading[1]!), items: [] });
      continuable = false;
      continue;
    }
    if (line.trim() === "") {
      continuable = false;
      continue;
    }
    const bullet = BULLET_RE.exec(line);
    if (bullet) {
      current.items.push(bullet[2]!.trim());
      continuable = true;
    } else if (continuable && /^\s/.test(line)) {
      current.items[current.items.length - 1] += ` ${line.trim()}`;
    } else {
      current.items.push(line.trim());
      continuable = false;
    }
  }
  return sections;
}

function comparable(text: string): string {
  return foldForMatch(text).replace(/\s+/g, " ").trim();
}

/**
 * Sections of `summary` with the formatter's empty markers and cross-section
 * repeats removed. A prose item repeats an earlier one when it equals it or is
 * its head (the bridge re-lists the user's request cut short); an identifier is
 * never dropped, since a path named in prose still belongs in its own list.
 */
export function buildCompactionDigest(summary: string): CompactionDigestSection[] {
  const kept: string[] = [];
  const digest: CompactionDigestSection[] = [];
  for (const section of splitSections(summary)) {
    const code = IDENTIFIER_SECTIONS.has(section.heading);
    const items: string[] = [];
    const sectionKept: string[] = [];
    for (const item of section.items) {
      if (EMPTY_MARKERS.has(item)) continue;
      const key = comparable(item);
      if (key === "") continue;
      if (!code && kept.some((earlier) => earlier.startsWith(key))) continue;
      items.push(item);
      if (!code) sectionKept.push(key);
    }
    kept.push(...sectionKept);
    if (items.length === 0) continue;
    digest.push({ heading: section.heading, items, ...(code ? { code: true as const } : {}) });
  }
  return digest;
}
