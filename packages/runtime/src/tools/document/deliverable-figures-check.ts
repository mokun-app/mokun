/**
 * Figures a deliverable shows that the conversation never gave — the glue
 * between a written page or Office file and `agent/evidence/deliverable-figures.ts`.
 *
 * The evidence is what the user wrote and what this conversation's tools
 * returned (`tool-call-context.ts`), minus what the model itself produced: a
 * write tool's result echoes the text it was given, and a skill / craft entry
 * is guidance written for the model with sample figures of its own — either
 * would "back" the very figures the check is looking for. Where the user
 * attached an image, its figures are invisible here, so nothing is claimed.
 *
 * Report only: the text states which figures nobody gave and what to do with
 * them; the deliverable is never changed and nothing is held.
 */

import { buildFigureEvidence, inventedFigures } from "../../agent/evidence/deliverable-figures.js";
import type { FigureEvidence } from "../../agent/evidence/deliverable-figures.js";
import { decodeEntities } from "../../utils/html-to-markdown.js";
import { RAW_TEXT_TAGS, parseHtmlTree, type HtmlElement } from "../../design/design-html-tree.js";
import { SKILL_LOADER_TOOL_NAMES } from "../definitions/handlers/skill-loader-tool-handlers.js";
import { toolCallWritesFiles } from "../tool-effects.js";
import {
  currentObservedToolResults,
  currentObservedUserInput
} from "../../utils/tool-call-context.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { extractDocumentArtifact } from "./extract-artifact.js";

/** Tools that hand the model instructions, not material of the user: skill entries and the craft doctrine. */
const handsOutGuidance = (toolName: string): boolean =>
  SKILL_LOADER_TOOL_NAMES.has(toolName) || toolName === "get_artifact_craft";

/**
 * Figures named in one report; the rest is a count, so a figure-heavy page
 * does not flood the history.
 * @provenance cap
 */
const MAX_REPORTED_FIGURES = 8;

/** What the conversation gave; null when the run cannot say (no run, or the user attached an image). */
export function observedFigureEvidence(): FigureEvidence | null {
  const user = currentObservedUserInput();
  if (!user || user.nonText) return null;
  const results = currentObservedToolResults()
    .filter(
      (result) =>
        !handsOutGuidance(result.toolName) && !toolCallWritesFiles(result.toolName, result.args)
    )
    .map((result) => result.content);
  return buildFigureEvidence([...user.texts, ...results]);
}

const HEADING_TAG_RE = /^h[1-6]$/;
/** A counter animation keeps its target in an attribute while the element shows a number that counts up to it. */
const COUNTER_ATTRIBUTE_RE = /^data-/;
const COUNTER_VALUE_RE = /^\d{4,}$/;
const COUNTING_TEXT_RE = /^\d[\d.,\u00a0\u202f ]*[+%kKM]?$/u;

function countsUp(html: string, el: HtmlElement): boolean {
  const own = el.children
    .flatMap((child) => (child.kind === "text" ? [html.slice(child.start, child.end)] : []))
    .join("")
    .trim();
  return COUNTING_TEXT_RE.test(own);
}

/** Visible text of a page, one unit per text node (script, style and drawn SVG text excluded). */
export function htmlFigureUnits(html: string): string[] {
  const units: string[] = [];
  const visit = (el: HtmlElement, heading: boolean): void => {
    if (RAW_TEXT_TAGS.has(el.tag) || el.tag === "svg" || el.tag === "template") return;
    if (countsUp(html, el)) {
      for (const [name, value] of el.attrs) {
        if (COUNTER_ATTRIBUTE_RE.test(name) && COUNTER_VALUE_RE.test(value.trim()))
          units.push(value.trim());
      }
    }
    const inHeading = heading || HEADING_TAG_RE.test(el.tag);
    for (const child of el.children) {
      if (child.kind === "element") {
        visit(child, inHeading);
        continue;
      }
      const text = decodeEntities(html.slice(child.start, child.end)).replace(/\s+/g, " ").trim();
      if (text) units.push(inHeading ? `# ${text}` : text);
    }
  };
  visit(parseHtmlTree(html), false);
  return units;
}

/** Anchor lines the document plane writes between units (`[table=1]`). */
const ANCHOR_LINE_RE = /^\[(?:table|slide|page|sheet|section)[=#:]?[^\]]*\]$/u;

/** Units of an extracted Office document: paragraphs and list items by line, a table row by cell. */
export function documentFigureUnits(unitTexts: readonly string[]): string[] {
  const out: string[] = [];
  for (const text of unitTexts) {
    for (const line of text.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || ANCHOR_LINE_RE.test(trimmed) || /^\|?[\s:|-]+\|?$/.test(trimmed)) continue;
      if (trimmed.startsWith("|")) {
        for (const cell of trimmed.split("|")) if (cell.trim()) out.push(cell.trim());
      } else {
        out.push(trimmed);
      }
    }
  }
  return out;
}

/** The finding for a deliverable's figures; empty when none. */
export function formatInventedFigures(figures: readonly string[]): string {
  if (figures.length === 0) return "";
  const shown = figures.slice(0, MAX_REPORTED_FIGURES).join(", ");
  const more = figures.length - MAX_REPORTED_FIGURES;
  return `figures nobody gave: ${shown}${more > 0 ? ` (+${more} more)` : ""} — neither the user's messages nor any tool result of this chat contain them. Use only figures the user gave; for the rest put a bracketed label without digits (like [number of customers]) or say where the figure comes from`;
}

/** Figures of a page's visible text that the conversation did not give. */
export function inventedPageFigures(html: string): string[] {
  const evidence = observedFigureEvidence();
  return evidence ? inventedFigures(htmlFigureUnits(html), evidence) : [];
}

/** Warning text for a written Office file (`create_document` / `create_presentation`); empty when nothing is flagged. */
export async function officeFiguresWarning(absPath: string): Promise<string> {
  const evidence = observedFigureEvidence();
  if (!evidence) return "";
  try {
    const artifact = await extractDocumentArtifact(absPath);
    const figures = inventedFigures(
      documentFigureUnits(artifact.units.map((unit) => unit.text)),
      evidence
    );
    const finding = formatInventedFigures(figures);
    return finding ? `${finding[0]!.toUpperCase()}${finding.slice(1)}.` : "";
  } catch (error) {
    noteSuppressedError("deliverable-figures-check.office", error, "best-effort");
    return "";
  }
}
