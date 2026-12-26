/**
 * The Design tab's view of a chat's artifacts: previewable HTML pages grouped
 * by their artifact folder (`artifacts/<folder>/` — the same unit promotion
 * copies). Several pages in one folder are variants of one design (A/B/C),
 * whatever tool wrote them; the page's own `<title>` labels each. Clients
 * render this listing — none groups or reads files itself.
 */

import fs from "node:fs";
import path from "node:path";

import {
  declaredPageMedium,
  readDesignProjectFact,
  resolvePageMedium
} from "../tools/artifact/page-medium.js";
import type { DesignOutputType } from "../contracts/design-output-type.js";
import { readRecordedMedium } from "../tools/artifact/artifact-manifest.js";
import {
  artifactExportFormatsFor,
  isDeckStagePage,
  type ArtifactExportFormat
} from "../tools/artifact/artifact-export.js";
import { pageFileDrift, readSystemSync, type SystemDrift } from "../design/design-system-drift.js";
import { pageSystemCopiesWrittenAt } from "../design/design-system-page-copy.js";
import { pageHasSound } from "../tools/artifact/artifact-motion-sound.js";
import { isMotionOutputType, pageHasMotion } from "../tools/artifact/artifact-motion-detect.js";
import { isUntouchedStarterCopy } from "../design/design-starter-copy-check.js";
import { latinEquivalentCutIndex } from "../utils/text-segmentation.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { type Lineage } from "../tools/artifact/artifact-lineage.js";
import { sessionLineageReader } from "../tools/artifact/artifact-lineage-entries.js";
import { lineageFactsReader, type LineageFacts } from "./artifact-lineage-facts.js";
import { isDesignSeedablePage, promotionUnit, walkFiles } from "./chat-files.js";
import {
  CHAT_ARTIFACTS_DIR,
  CHATS_DIR,
  chatSessionRoot
} from "../workspace/chat-session-layout.js";
import {
  keptPreviewPages,
  libraryPreviewPages,
  type PreviewPageFile
} from "./chat-artifact-previews-kept.js";
import { isValidSessionId } from "../workspace/session-id.js";

export interface ArtifactPreviewPage {
  /** Session ref (`artifacts/<folder>/<page>.html`). */
  ref: string;
  absolutePath: string;
  /** The page's `<title>`, when it has one. */
  title?: string;
  /**
   * When the page last changed as rendered: its file, or the design-system
   * files copied next to it (a system switch rewrites only those), so clients
   * reload the preview on either.
   */
  modifiedAt: number;
  size: number;
  /**
   * The design medium the page is judged as (`resolvePageMedium`): its
   * Design project's output type (`auto` while the model chooses), else what
   * the page declares. Absent for a page that declares none (an app page).
   * Clients gate the design review (comments, Critique / Improve, versions) on
   * its presence, never on `canOpenInDesign`.
   */
  medium?: DesignOutputType;
  /**
   * Present (true) when the page can go to the Design tab (`isDesignSeedablePage`,
   * the same rule as `ChatFileEntry.canOpenInDesign`), outside a Design project.
   * Clients offer exactly these, whatever the page's age or medium.
   */
  canOpenInDesign?: true;
  /**
   * Present when the page was written before its design's system changed in
   * its source (a component it carries by `data-component`, a token it reads)
   * — the page shows the earlier version. Report only; clients mark the page.
   */
  drift?: SystemDrift;
  /**
   * Present when the page is a copy (`artifacts/<folder>/.mokun/lineage.json`,
   * the same record for every page of the folder): where it was copied from and
   * at which version. Report only; clients show the provenance.
   */
  lineage?: Lineage;
  /**
   * Present when a copy's source changed or vanished, or copies of this page
   * changed (`chat/artifact-lineage-facts.ts`). Data only; clients word it.
   */
  lineageFacts?: LineageFacts;
}

export interface ArtifactPreviewUnit {
  /** The chat whose folder holds the pages; refs are relative to it. */
  sessionId: string;
  /** `artifacts/<folder>` (or the page's own ref when it sits directly in artifacts/). */
  unit: string;
  modifiedAt: number;
  /** Variants, in stable name order. */
  pages: ArtifactPreviewPage[];
  /**
   * Export formats that make sense for this design (`artifact-export.ts`):
   * slides only for a deck, video (mp4 / gif / webm) only for motion and
   * only what this machine can produce. Clients offer exactly these.
   */
  exports: ArtifactExportFormat[];
  /**
   * What the folder is, which decides where a design opens: a slide deck, a
   * film (motion), or plain pages (a page, a site, variants).
   */
  kind: ArtifactUnitKind;
}

export type ArtifactUnitKind = "deck" | "film" | "page";

function unitKind(deck: boolean, motion: boolean): ArtifactUnitKind {
  return deck ? "deck" : motion ? "film" : "page";
}

const PREVIEWABLE = /\.html?$/i;
/**
 * Enough bytes for any real `<head>`; the rest of the page is never read.
 * @provenance design
 */
const TITLE_SCAN_BYTES = 16_384;
const MAX_TITLE_LATIN_CHARS = 120;

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " "
};

/** The first `bytes` of a file as text; null when it cannot be read. */
function readPrefix(abs: string, bytes: number): string | null {
  try {
    const fd = fs.openSync(abs, "r");
    try {
      const buffer = Buffer.alloc(bytes);
      const read = fs.readSync(fd, buffer, 0, bytes, 0);
      return buffer.subarray(0, read).toString("utf8");
    } finally {
      fs.closeSync(fd);
    }
  } catch (error) {
    noteSuppressedError("chat-artifact-previews.read-prefix", error, "probe");
    return null;
  }
}

/**
 * Enough of a page to find its deck stage (`<div data-deck>` opens the body,
 * after the stage style and script in the head) behind inline styles and
 * fonts; a page that keeps its stage further in is offered as a plain page.
 * @provenance design
 */
const DECK_SCAN_BYTES = 262_144;
const deckScanCache = new Map<string, boolean>();
const MAX_DECK_SCAN_CACHE = 512; // @provenance cap

/** Whether the page carries the deck stage; cached per page version. */
function pageHasDeckStage(abs: string, stat: { mtimeMs: number; size: number }): boolean {
  const key = `${abs}:${stat.mtimeMs}:${stat.size}`;
  const cached = deckScanCache.get(key);
  if (cached !== undefined) return cached;
  const deck = isDeckStagePage(readPrefix(abs, DECK_SCAN_BYTES) ?? "");
  if (deckScanCache.size >= MAX_DECK_SCAN_CACHE) deckScanCache.clear();
  deckScanCache.set(key, deck);
  return deck;
}

/** The text of a page's `<title>` (entities decoded, whitespace collapsed), or undefined. */
export function readHtmlTitle(abs: string): string | undefined {
  const head = readPrefix(abs, TITLE_SCAN_BYTES);
  if (head === null) return undefined;
  const raw = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1];
  if (!raw) return undefined;
  const text = raw
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, code: string) => {
      if (code.startsWith("#x") || code.startsWith("#X")) {
        return String.fromCodePoint(Number.parseInt(code.slice(2), 16));
      }
      if (code.startsWith("#")) return String.fromCodePoint(Number.parseInt(code.slice(1), 10));
      return ENTITIES[code.toLowerCase()] ?? entity;
    })
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return undefined;
  return text.slice(0, latinEquivalentCutIndex(text, MAX_TITLE_LATIN_CHARS));
}

/** A package folder's pages are build inputs, not designs. */
const DEPENDENCY_DIR = "node_modules";

/**
 * A unit's pages are its shallowest HTML files: the variants of one design sit
 * side by side, while pages nested deeper (a site's subpages, a build's output)
 * belong to the design, not to its variant grid. A unit that keeps its pages
 * only in a subfolder (`artifacts/brand/specimen/index.html`) shows those.
 */
function shallowestPerUnit<T extends { ref: string; unit: string }>(entries: readonly T[]): T[] {
  const shallowest = new Map<string, number>();
  for (const { ref, unit } of entries) {
    const depth = ref.split("/").length;
    shallowest.set(unit, Math.min(shallowest.get(unit) ?? depth, depth));
  }
  return entries.filter(({ ref, unit }) => ref.split("/").length === shallowest.get(unit));
}

/**
 * Previewable pages of a chat session's artifacts, grouped by folder, newest
 * folder first. A unit the chat kept (`chat-kept.ts`) is listed under the ref
 * it knew, so its previews, comments and exports still address it.
 */
export function listChatArtifactPreviews(
  projectRoot: string,
  sessionId: string
): { units: ArtifactPreviewUnit[] } {
  const sessionRoot = chatSessionRoot(projectRoot, sessionId);
  const found: PreviewPageFile[] = [];
  walkFiles(
    path.join(sessionRoot, CHAT_ARTIFACTS_DIR),
    CHAT_ARTIFACTS_DIR,
    (abs, ref, stat) => {
      if (PREVIEWABLE.test(ref) && !isUntouchedStarterCopy(abs))
        found.push({ abs, ref, unit: promotionUnit(ref) ?? ref, stat });
    },
    (ref) => ref.split("/").includes(DEPENDENCY_DIR)
  );
  found.push(...keptPreviewPages(sessionRoot));
  return { units: previewUnits(projectRoot, sessionId, found) };
}

/** The units `found` pages make up: variants grouped by folder, with the medium, kind and exports of each. */
function previewUnits(
  projectRoot: string,
  sessionId: string,
  found: readonly PreviewPageFile[]
): ArtifactPreviewUnit[] {
  const sessionRoot = chatSessionRoot(projectRoot, sessionId);
  const fact = readDesignProjectFact(projectRoot);
  const changes = fact ? readSystemSync(projectRoot).changes : [];
  const lineageOf = sessionLineageReader(sessionRoot);
  const factsOf = lineageFactsReader();
  const byUnit = new Map<string, ArtifactPreviewPage[]>();
  const deckUnits = new Set<string>();
  const deckMediumUnits = new Set<string>();
  const motionUnits = new Set<string>();
  const soundUnits = new Set<string>();
  for (const { abs, ref, unit, stat } of shallowestPerUnit(found)) {
    const title = readHtmlTitle(abs);
    const medium = resolvePageMedium(
      fact,
      declaredPageMedium(readRecordedMedium(abs), readPrefix(abs, TITLE_SCAN_BYTES) ?? "")
    );
    if (medium === "deck") deckMediumUnits.add(unit);
    else if (pageHasDeckStage(abs, stat)) deckUnits.add(unit);
    if (isMotionOutputType(medium ?? undefined)) motionUnits.add(unit);
    else if (!motionUnits.has(unit) && pageHasMotion(abs, stat)) motionUnits.add(unit);
    const moving = motionUnits.has(unit);
    if (moving && !soundUnits.has(unit) && pageHasSound(abs, stat)) soundUnits.add(unit);
    const pages = byUnit.get(unit) ?? [];
    const drift = pageFileDrift(abs, stat.mtimeMs, changes);
    const lineage = lineageOf(ref);
    pages.push({
      ref,
      absolutePath: abs,
      ...(title ? { title } : {}),
      modifiedAt: Math.max(stat.mtimeMs, pageSystemCopiesWrittenAt(abs)),
      size: stat.size,
      ...(drift ? { drift } : {}),
      ...(lineage ? { lineage } : {}),
      ...factsOf({ projectRoot, sessionRoot, ref, unit }, lineage),
      ...(medium ? { medium } : {}),
      ...(!fact &&
      isDesignSeedablePage(ref, ref.startsWith("library/") ? "library" : "session", true)
        ? { canOpenInDesign: true as const }
        : {})
    });
    byUnit.set(unit, pages);
  }
  const units = [...byUnit.entries()].map(([unit, pages]) => ({
    sessionId,
    unit,
    modifiedAt: Math.max(...pages.map((page) => page.modifiedAt)),
    pages: pages.sort((a, b) => a.ref.localeCompare(b.ref)),
    kind: unitKind(deckUnits.has(unit) || deckMediumUnits.has(unit), motionUnits.has(unit)),
    exports: artifactExportFormatsFor({
      deckStage: deckUnits.has(unit),
      deckProject: deckMediumUnits.has(unit),
      motion: motionUnits.has(unit),
      sound: soundUnits.has(unit)
    })
  }));
  units.sort((a, b) => b.modifiedAt - a.modifiedAt);
  return units;
}

/**
 * Previewable pages of every chat in a project — a design project is one
 * body of work however many chats it took. Newest folder first; each unit
 * names its chat, so acting on a page (comments, review, export) addresses
 * the chat that owns it. A page a chat kept is listed under that chat (once);
 * a library page no live chat accounts for (its keeper was deleted, a user or
 * hand-off entry) is listed as `library/<entry>/…` under the chat that made it
 * while that exists, else under the project's first chat (stable across
 * viewers, so a design board keeps one id per page), else `viewerSessionId`;
 * refs of the library resolve from any chat of the project.
 */
export function listProjectArtifactPreviews(
  projectRoot: string,
  options: { viewerSessionId?: string } = {}
): {
  units: ArtifactPreviewUnit[];
} {
  let sessions: string[];
  try {
    sessions = fs.readdirSync(path.join(projectRoot, CHATS_DIR)).filter(isValidSessionId);
  } catch (error) {
    noteSuppressedError("chat-artifact-previews.list-project", error, "probe");
    return { units: [] };
  }
  const units = sessions.flatMap(
    (sessionId) => listChatArtifactPreviews(projectRoot, sessionId).units
  );
  const listed = new Set(units.flatMap((unit) => unit.pages.map((page) => page.absolutePath)));
  const owned = libraryPreviewPages(
    projectRoot,
    listed,
    [...sessions].sort()[0] ?? options.viewerSessionId
  );
  for (const [sessionId, pages] of owned)
    units.push(...previewUnits(projectRoot, sessionId, pages));
  units.sort((a, b) => b.modifiedAt - a.modifiedAt || a.sessionId.localeCompare(b.sessionId));
  return { units };
}

/** The most recently written page of a listing (not a unit's first page by name). */
export function newestArtifactPreviewPage(
  units: readonly ArtifactPreviewUnit[]
): { sessionId: string; page: ArtifactPreviewPage } | null {
  let best: { sessionId: string; page: ArtifactPreviewPage } | null = null;
  for (const unit of units) {
    for (const page of unit.pages) {
      if (!best || page.modifiedAt > best.page.modifiedAt)
        best = { sessionId: unit.sessionId, page };
    }
  }
  return best;
}
