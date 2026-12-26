/**
 * Where machine text meets the chunkers: spans of base64, hex, minified code
 * and number lists are cut out of what a file contributes, and a file that is
 * nothing but such output keeps its card only — its name, size and verdict,
 * which is all a person can search for. The detector is
 * `project-knowledge-machine-text.ts`.
 */

import { joinDocumentUnits } from "../tools/document/disclosure.js";
import type { DocumentArtifact } from "../tools/document/types.js";
import type { CooperativeSteps } from "../utils/cooperative-slice.js";
import { graphemeCutIndex, latinEquivalentLength } from "../utils/text-segmentation.js";
import { formatBytes } from "../utils/text-utils.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";
import type { KnowledgeChunk } from "./project-knowledge-chunking.js";
import { CARD_EXTRACT_CHARS } from "./project-knowledge-document-chunks.js";
import { MACHINE_TEXT_LIMITS } from "../utils/project-knowledge-machine-spans.js";
import {
  MACHINE_TEXT_MARKER,
  reduceMachineTextsSteps,
  type MachineTextReduction
} from "../utils/project-knowledge-machine-text.js";

/**
 * A file that lost less than this share of its text loses it without a note (a token in a log line).
 * @provenance design
 */
const REPORT_SHARE = 0.1;

export interface MachineFileFacts {
  label: string;
  /** What the card calls the file: the document kind, or `code`. */
  kindWord: string;
  sizeBytes: number;
}

export interface MachineTextOutcome {
  /** The card that replaces every chunk of the file; absent while readable text remains. */
  card?: KnowledgeChunk;
  limitation?: string;
}

function describe(reduction: MachineTextReduction): string {
  const percent = Math.min(100, Math.round(reduction.share * 100));
  return `${reduction.verdict?.evidence ?? "data"}, ${percent} % of the text`;
}

/** The card of a file with nothing readable beyond what the card itself carries. */
function machineFileCard(facts: MachineFileFacts, generated: string, kept: string): KnowledgeChunk {
  const flat = kept.replace(/\s+/g, " ").trim();
  const extract = flat.slice(0, graphemeCutIndex(flat, CARD_EXTRACT_CHARS));
  const lines = [
    `File: ${facts.label} (${facts.kindWord}, ${formatBytes(facts.sizeBytes)})`,
    ...(extract ? [`Extract: ${extract}`] : []),
    `Generated: ${generated}; not indexed`
  ];
  return { text: lines.join("\n"), heading: "file card", kind: "card" };
}

/**
 * A Source Map v3 document (`version` 3, `mappings`, `sources`): a bundler's
 * output whose `sourcesContent` copies code that lives in its own files, so
 * nothing in it is worth a chunk — and it reads as ordinary text, which the
 * span detector rightly leaves alone.
 */
function isSourceMap(text: string): boolean {
  const head = text.trimStart();
  if (!head.startsWith("{") || !head.includes('"mappings"')) return false;
  try {
    const parsed: unknown = JSON.parse(head);
    return (
      isRecord(parsed) &&
      parsed.version === 3 &&
      typeof parsed.mappings === "string" &&
      Array.isArray(parsed.sources)
    );
  } catch (error) {
    noteSuppressedError("project-knowledge-machine-chunks.source-map", error, "probe");
    return false;
  }
}

const SOURCE_MAP_EVIDENCE = "source map";

function sourceMapOutcome(facts: MachineFileFacts): MachineTextOutcome {
  return {
    card: machineFileCard(facts, SOURCE_MAP_EVIDENCE, ""),
    limitation: `machine-generated content (${SOURCE_MAP_EVIDENCE}) — only the file card was indexed`
  };
}

function decide(
  reduction: MachineTextReduction,
  facts: MachineFileFacts,
  tabular: boolean
): MachineTextOutcome {
  if (reduction.removedChars === 0) return {};
  const keptChars = reduction.totalChars - reduction.removedChars;
  if (!tabular && reduction.share >= MACHINE_TEXT_LIMITS.dominantShare) {
    // Only a small remainder can fit the card; the exact measure then runs on a short text.
    const kept = keptChars <= 4 * CARD_EXTRACT_CHARS ? readableOf(reduction.texts) : null;
    if (kept !== null && latinEquivalentLength(kept) <= CARD_EXTRACT_CHARS) {
      return {
        card: machineFileCard(facts, describe(reduction), kept),
        limitation: `machine-generated content (${describe(reduction)}) — only the file card was indexed`
      };
    }
  }
  return reduction.share >= REPORT_SHARE
    ? { limitation: `machine-generated content (${describe(reduction)}) was left out` }
    : {};
}

function readableOf(texts: readonly string[]): string {
  return texts.join("\n").replaceAll(MACHINE_TEXT_MARKER, "").trim();
}

/**
 * A document with its machine spans cut out of every unit that is not a table
 * (rows are chunked as rows, whatever they hold). The cached artifact is not
 * changed; the same object comes back when nothing was cut.
 */
export function* withoutMachineTextSteps(
  artifact: DocumentArtifact,
  facts: MachineFileFacts
): CooperativeSteps<MachineTextOutcome & { artifact: DocumentArtifact }> {
  // The joined text carries part headings; a source map is one unit of raw JSON.
  const [only, ...more] = artifact.units;
  if (only && more.length === 0 && isSourceMap(only.text)) {
    return { artifact, ...sourceMapOutcome(facts) };
  }
  const prose = artifact.units.filter((unit) => !unit.tables?.length);
  const reduction = yield* reduceMachineTextsSteps(prose.map((unit) => unit.text));
  if (reduction.removedChars === 0) return { artifact };
  const tabular = prose.length < artifact.units.length;
  const reducedText = new Map(prose.map((unit, at) => [unit, reduction.texts[at]!]));
  const units = artifact.units.map((unit) => {
    const text = reducedText.get(unit);
    return text === undefined ? unit : { ...unit, text };
  });
  const text = joinDocumentUnits(units);
  return {
    artifact: { ...artifact, units, text, charCount: text.length },
    ...decide(reduction, facts, tabular)
  };
}

/** Source text with its machine spans cut out (a minified bundle, an inlined data URI). */
export function* sourceWithoutMachineTextSteps(
  source: string,
  facts: MachineFileFacts
): CooperativeSteps<MachineTextOutcome & { text: string }> {
  if (isSourceMap(source)) return { text: source, ...sourceMapOutcome(facts) };
  const reduction = yield* reduceMachineTextsSteps([source]);
  return { text: reduction.texts[0]!, ...decide(reduction, facts, false) };
}
