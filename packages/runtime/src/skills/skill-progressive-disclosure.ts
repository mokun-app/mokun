/**
 * Progressive disclosure for skill packages — treat `reference/*` as a lookup,
 * not a checklist. Soft-caps excess reads before the first deliverable write
 * and soft-caps per-call reference file size so one preload cannot fill KV.
 *
 * The same plane owns the oversized-SKILL.md case: a router that does not fit
 * the injection budget is clamped with an explicit continuation pointer, never
 * dropped. Silently skipping it made the skill invisible to the model while the
 * GUI still reported it active.
 */

import { renderSteerTraceFromRemedy } from "../agent/orchestrator/recovery-mode.js";
import { countTokens, truncateToTokenLimit } from "../utils/tokenizer.js";
import { isCodeMockupSegments } from "../design/code-mockups.js";
import type { SkillSurfaceMode } from "./skill-surface.js";
import {
  isSkillOutputPath,
  normalizeSkillRelPath,
  SKILL_OUTPUT_TMP_DIR
} from "./skill-output-paths.js";

/** Soft max unique `reference/*` reads before the first deliverable write. */
export const DEFAULT_REFERENCE_READS_BEFORE_WRITE = 2;

/**
 * Per-call soft cap for agent reads of `reference/*` (paginate with offset_bytes).
 * Hard ceiling remains in skill-files (GUI / explicit maxBytes).
 */
export const AGENT_REFERENCE_READ_BYTES = 64 * 1024;

export interface SkillProgressiveDisclosureState {
  /** Unique normalized reference paths already returned this session. */
  referenceReads: string[];
  /** True after a deliverable source write (skill_output/, the chat's artifacts/, or a code mockup). */
  deliverableWritten: boolean;
}

export function createSkillProgressiveDisclosureState(): SkillProgressiveDisclosureState {
  return { referenceReads: [], deliverableWritten: false };
}

/**
 * The Agent Skills spec names this directory `references/`; Mokun's own skills
 * were written with `reference/`. Both count — recognising only the singular
 * left every spec-conformant package outside the read cap and the preload
 * soft-cap, which is exactly the case those guards exist for.
 */
export function isSkillPackageReferencePath(relativePath: string): boolean {
  const n = normalizeSkillRelPath(relativePath);
  return /^references?(\/|$)/.test(n);
}

/** The skill router itself. Large routers are paginated like `reference/*`. */
export function isSkillRouterPath(relativePath: string): boolean {
  return normalizeSkillRelPath(relativePath).toLowerCase() === "skill.md";
}

/** HTML under skill_output/, excluding tmp scratch. */
export function isSkillDeliverableSourcePath(logicalPath: string): boolean {
  const n = normalizeSkillRelPath(logicalPath);
  if (!isSkillOutputPath(n)) return false;
  if (n === SKILL_OUTPUT_TMP_DIR || n.startsWith(`${SKILL_OUTPUT_TMP_DIR}/`)) return false;
  return /\.html?$/i.test(n) && !n.includes("/tmp/");
}

/** HTML the chat stores as an artifact (`artifacts/…`) — the deliverable scope of a chat without skill-owned output. */
export function isChatDeliverableSourcePath(logicalPath: string): boolean {
  const n = normalizeSkillRelPath(logicalPath);
  return n.startsWith("artifacts/") && /\.html?$/i.test(n);
}

/** HTML a code session drafts as a design mockup (`.mokun/mockups/<name>/…`). */
export function isCodeMockupSourcePath(logicalPath: string): boolean {
  const n = normalizeSkillRelPath(logicalPath);
  return isCodeMockupSegments(n.split("/")) && /\.html?$/i.test(n);
}

/** Where a surface stores deliverable source; the hint names a folder only when the surface has one. */
const DELIVERABLE_FOLDERS: Readonly<Record<SkillSurfaceMode, string>> = {
  chat: " in its output folder (`artifacts/<name>/`, or the skill's `skill_output/`)",
  code: ""
};

export function defaultAgentSkillReadMaxBytes(relativePath: string): number | undefined {
  if (isSkillPackageReferencePath(relativePath)) return AGENT_REFERENCE_READ_BYTES;
  // A clamped router hands the model a `read_skill_file SKILL.md` pointer; without
  // this cap that call would return the whole (by definition oversized) file.
  if (isSkillRouterPath(relativePath)) return AGENT_REFERENCE_READ_BYTES;
  return undefined;
}

/** An oversized skill body clamped to the injection budget. */
export interface ClampedSkillBody {
  text: string;
  /** Byte length of `text` — the offset the model continues reading from. */
  shownBytes: number;
  /** Byte length of the full body. */
  totalBytes: number;
}

/**
 * Clamp a SKILL.md body to `budgetTokens`. Returns null when it already fits.
 *
 * Token-exact (not chars/4): a router that overshoots the budget is the case
 * this exists for, so the estimate has to be the same one the budget gate uses.
 */
export function clampSkillBodyToTokenBudget(
  body: string,
  budgetTokens: number
): ClampedSkillBody | null {
  const totalBytes = Buffer.byteLength(body, "utf8");
  if (budgetTokens > 0 && countTokens(body) <= budgetTokens) return null;
  const text = truncateToTokenLimit(body, Math.max(0, budgetTokens));
  return { text, shownBytes: Buffer.byteLength(text, "utf8"), totalBytes };
}

/**
 * Continuation pointer for a clamped router.
 *
 * `bodyByteOffsetInFile` is where the body starts inside SKILL.md (after the
 * frontmatter) so the offset handed to the model is an offset into the real
 * file. When it is unknown the pointer omits the offset rather than naming a
 * wrong one — the model re-reads from the top, which is wasteful but honest.
 */
export function buildClampedSkillBodyPointer(
  clamped: ClampedSkillBody,
  bodyByteOffsetInFile?: number
): string {
  const resume =
    bodyByteOffsetInFile === undefined
      ? '`read_skill_file` with `path="SKILL.md"` (paginate with `offset_bytes`)'
      : `\`read_skill_file\` with \`path="SKILL.md"\`, \`offset_bytes=${
          bodyByteOffsetInFile + clamped.shownBytes
        }\``;
  return [
    "",
    `[SKILL.md TRUNCATED — ${clamped.shownBytes} of ${clamped.totalBytes} bytes shown. This skill is loaded and active; the text above is the beginning of its instructions, not all of them.]`,
    `Before acting on a part of this skill you have not seen, continue reading with ${resume}.`,
    "Do NOT call `load_skill` for this skill again — it is already loaded."
  ].join("\n");
}

export function buildProgressiveDisclosureHint(
  state: SkillProgressiveDisclosureState,
  surface: SkillSurfaceMode,
  softCap: number = DEFAULT_REFERENCE_READS_BEFORE_WRITE
): string | null {
  if (state.deliverableWritten) return null;
  if (state.referenceReads.length <= softCap) return null;
  const already = state.referenceReads.slice(0, 8).join(", ");
  return renderSteerTraceFromRemedy(
    `you already read ${state.referenceReads.length} skill reference files before writing the deliverable (soft cap ${softCap}); ` +
      "treat the skill router as a lookup and do not preload every reference. " +
      `Plan from SKILL.md (and its catalog, if it ships one), write the deliverable source${DELIVERABLE_FOLDERS[surface]}, then read further references only when a step needs them. ` +
      `Already read: ${already}${state.referenceReads.length > 8 ? "…" : ""}`
  );
}

export function noteSkillReferenceRead(
  state: SkillProgressiveDisclosureState,
  relativePath: string,
  surface: SkillSurfaceMode,
  softCap: number = DEFAULT_REFERENCE_READS_BEFORE_WRITE
): { state: SkillProgressiveDisclosureState; hint: string | null } {
  if (!isSkillPackageReferencePath(relativePath) || state.deliverableWritten) {
    return { state, hint: null };
  }
  const norm = normalizeSkillRelPath(relativePath);
  const referenceReads = state.referenceReads.includes(norm)
    ? state.referenceReads
    : [...state.referenceReads, norm];
  const next = { ...state, referenceReads };
  return { state: next, hint: buildProgressiveDisclosureHint(next, surface, softCap) };
}

export function noteSkillDeliverableWrite(
  state: SkillProgressiveDisclosureState,
  logicalPath: string
): SkillProgressiveDisclosureState {
  if (
    !isSkillDeliverableSourcePath(logicalPath) &&
    !isChatDeliverableSourcePath(logicalPath) &&
    !isCodeMockupSourcePath(logicalPath)
  ) {
    return state;
  }
  return { ...state, deliverableWritten: true };
}

/** Append disclosure hint to a plain-text skill file read result. */
export function appendProgressiveDisclosureHint(content: string, hint: string | null): string {
  if (!hint) return content;
  return `${content}\n\n${hint}`;
}
