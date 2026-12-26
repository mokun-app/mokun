/**
 * Render check for HTML pages the chat writes. Code mode has the auto-verify
 * plane; a chat page gets this one. Once a page is complete (its last
 * tag is `</html>` — partial `workspace_create` + `workspace_append` writes
 * are skipped), its tag structure is read and it is loaded in headless
 * Chromium at phone and desktop width under the viewer's network policy;
 * unbalanced tags, script errors, libraries that did not load, requests the
 * viewer blocks, horizontal overflow, empty panels and (pages with a medium) low
 * text contrast are reported into history; a motion design page (animation,
 * 3D object) is also sampled as a film (`tools/artifact/artifact-motion-check.ts`:
 * empty first frame, frozen stretches, text cut off or overlapping, a picture
 * that differs after scrubbing back, layout properties animated, clock / random / network at play time). The page's
 * visible figures are held to what the user and this chat's tools gave
 * (`tools/document/deliverable-figures-check.ts`). A write
 * warns about structure once, a browser repairs it silently — this keeps
 * reporting until the page is balanced. Report only: it never holds Done or blocks a write, and the same
 * version of a page is checked once. The whiteboard, renderer-owned, runs its
 * own check.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { ARTIFACT_LIBRARY_HOSTS } from "../../tools/artifact/artifact-network-policy.js";
import {
  inspectRenderedPage,
  type RenderedPageInspection
} from "../../tools/browser-verify/render-export.js";
import { PAGE_MEDIUM_ATTRIBUTE, pageMedium } from "../../design/design-project-fact.js";
import { isDesignOutputType, type DesignOutputType } from "../../contracts/design-output-type.js";
import { isMotionOutputType } from "../../tools/artifact/artifact-video.js";
import {
  checkMotionPage,
  formatMotionFindings,
  type MotionCheckInput
} from "../../tools/artifact/artifact-motion-check.js";
import type { MotionFinding } from "../../tools/artifact/artifact-motion-source.js";
import { currentObservedToolResults } from "../../utils/tool-call-context.js";
import {
  inventedPageFigures,
  formatInventedFigures
} from "../../tools/document/deliverable-figures-check.js";
import { assessWriteStructure } from "../../tools/workspace-write/structural-validation.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { isCompleteHtmlPage } from "../../design/design-html-tree.js";

/** Tools whose renderer already inspects the page it saves. */
const RENDERER_CHECKED_TOOLS = new Set(["create_whiteboard_artifact"]);
const MAX_REPORTED_ERRORS = 3; // @provenance cap
const EMPTY_INSPECTION: RenderedPageInspection = {
  errors: [],
  overflowWidths: [],
  emptyPanels: [],
  blankWidths: [],
  blockedRequests: [],
  failedLoads: [],
  missingFiles: [],
  lowContrast: []
};

export interface RenderCheckTarget {
  /** Workspace-relative path as the model wrote it. */
  path: string;
  abs: string;
  html: string;
  digest: string;
}

/** Complete HTML pages among this batch's writes, minus versions already checked. */
export function selectRenderCheckTargets(
  workspaceRoot: string,
  writes: ReadonlyArray<{ path: string; tool: string }>,
  checked: Map<string, string>
): RenderCheckTarget[] {
  const out: RenderCheckTarget[] = [];
  const seen = new Set<string>();
  for (const write of writes) {
    if (RENDERER_CHECKED_TOOLS.has(write.tool) || !/\.html?$/i.test(write.path)) continue;
    const abs = path.resolve(workspaceRoot, write.path);
    if (seen.has(abs) || !existsSync(abs)) continue;
    seen.add(abs);
    let html: string;
    try {
      html = readFileSync(abs, "utf8");
    } catch (error) {
      noteSuppressedError("chat-html-render-check.read", error, "best-effort");
      continue;
    }
    if (!isCompleteHtmlPage(html)) continue;
    const digest = createHash("sha256").update(html).digest("hex");
    if (checked.get(abs) === digest) continue;
    out.push({ path: write.path, abs, html, digest });
  }
  return out;
}

/** One history line per page with findings; empty when the page is clean. */
export function formatRenderCheckFindings(
  pagePath: string,
  inspection: RenderedPageInspection,
  structureIssues: readonly string[] = [],
  motion: readonly MotionFinding[] = [],
  undeclaredMedium: DesignOutputType | null = null,
  inventedFigures: readonly string[] = []
): string {
  const findings: string[] = [];
  if (inventedFigures.length > 0) findings.push(formatInventedFigures(inventedFigures));
  if (undeclaredMedium) {
    findings.push(
      `no medium: this chat opened the ${undeclaredMedium} design skill, but the page does not say it is one — open it with <html lang="…" ${PAGE_MEDIUM_ATTRIBUTE}="${undeclaredMedium}"> so the preview and the checks treat it as a ${undeclaredMedium}`
    );
  }
  if (structureIssues.length > 0) {
    findings.push(`unbalanced tags: ${structureIssues.slice(0, 3).join(" ")}`);
  }
  if (inspection.missingFiles.length > 0) {
    const shown = inspection.missingFiles.slice(0, MAX_REPORTED_ERRORS);
    const more = inspection.missingFiles.length - shown.length;
    findings.push(
      `missing beside the page: ${shown.join(", ")}${more > 0 ? ` (+${more} more)` : ""} — copy the file there or fix the path`
    );
  }
  if (inspection.failedLoads.length > 0) {
    findings.push(
      `did not load: ${inspection.failedLoads.slice(0, MAX_REPORTED_ERRORS).join(", ")}`
    );
  }
  if (inspection.blockedRequests.length > 0) {
    findings.push(
      `blocked by the viewer policy: ${inspection.blockedRequests.slice(0, MAX_REPORTED_ERRORS).join(", ")} (the viewer loads scripts, styles and fonts only from ${ARTIFACT_LIBRARY_HOSTS.join(", ")}; no remote images, fetch or other hosts — inline them or use a listed host)`
    );
  }
  const errors = inspection.errors.slice(0, MAX_REPORTED_ERRORS);
  if (errors.length > 0) {
    findings.push(
      `script errors: ${errors.join(" | ")}${inspection.errors.length > errors.length ? ` (+${inspection.errors.length - errors.length} more)` : ""}`
    );
  }
  if (inspection.overflowWidths.length > 0) {
    const culprits = inspection.overflowCulprits ?? [];
    findings.push(
      `horizontal scrolling at ${inspection.overflowWidths.join(" and ")} px width${culprits.length > 0 ? ` (past the right edge: ${culprits.join(", ")})` : ""}`
    );
  }
  if (inspection.blankWidths.length > 0) {
    findings.push(
      `the first screen shows nothing at ${inspection.blankWidths.join(" and ")} px width (content stays hidden — check scripts that reveal it, keep it visible without them)`
    );
  }
  if (inspection.emptyPanels.length > 0) {
    findings.push(`empty sections: ${inspection.emptyPanels.join(", ")}`);
  }
  if (inspection.lowContrast.length > 0) {
    findings.push(
      `text below WCAG AA contrast: ${inspection.lowContrast.slice(0, MAX_REPORTED_ERRORS).join(", ")}${inspection.lowContrast.length > MAX_REPORTED_ERRORS ? ` (+${inspection.lowContrast.length - MAX_REPORTED_ERRORS} more)` : ""}`
    );
  }
  if (motion.length > 0) findings.push(`film: ${formatMotionFindings(motion)}`);
  if (findings.length === 0) return "";
  return `[RENDER CHECK] ${pagePath} (rendered under the viewer's network policy at phone and desktop width): ${findings.join("; ")}. Fix what affects the user; this check does not block anything.`;
}

/**
 * Output types that are pages a reader opens on any screen, so a horizontal
 * scrollbar at phone width is a defect. Every other type (an app mockup's
 * device canvas, a deck stage, an animation, a 3D scene, a whiteboard, a
 * free-form or auto-chosen canvas, a specimen board) is sized for itself.
 */
const PAGE_LIKE_TYPES: ReadonlySet<DesignOutputType> = new Set([
  "website",
  "document",
  "resume",
  "html_email",
  "research",
  "dashboard"
]);

/** Scenes where text sits over drawn art: the page background says nothing about legibility. */
const SCENE_TYPES: ReadonlySet<DesignOutputType> = new Set(["animation", "object_3d"]);

/**
 * What a design project's page is held to. Sections the design leaves open are
 * its choice, a fixed canvas may overflow a phone, and contrast is read only
 * where text sits on the page's own backgrounds.
 */
export function designRenderFindings(
  inspection: RenderedPageInspection,
  outputType: DesignOutputType
): RenderedPageInspection {
  return {
    ...inspection,
    emptyPanels: [],
    overflowWidths: PAGE_LIKE_TYPES.has(outputType) ? inspection.overflowWidths : [],
    lowContrast: SCENE_TYPES.has(outputType) ? [] : inspection.lowContrast
  };
}

/**
 * The one page medium this conversation's design skill entries opened
 * (`get_artifact_craft` answered with a skill — the model's own declaration);
 * null when none or several were opened, since then a page's medium is not
 * known from the chat.
 */
export function openedDesignMedium(): DesignOutputType | null {
  const media = new Set<DesignOutputType>();
  for (const result of currentObservedToolResults()) {
    if (result.toolName !== "get_artifact_craft" || !result.content.includes('"skill_id"'))
      continue;
    const args = parseNormalizedToolArguments(result.args, { toolName: result.toolName });
    const medium = args.medium ?? args.family;
    if (isDesignOutputType(medium) && medium !== "auto") media.add(medium);
  }
  return media.size === 1 ? [...media][0]! : null;
}

const checkedByRun = new WeakMap<object, Map<string, string>>();

/**
 * Check this batch's complete HTML pages and report findings through
 * `report`. `runKey` scopes the "checked once" memory (the loop context).
 */
export async function runChatHtmlRenderCheck(input: {
  runKey: object;
  workspaceRoot: string;
  writes: ReadonlyArray<{ path: string; tool: string }>;
  report: (message: string) => void;
  /** One trace row per checked page (`verification_check`). */
  onChecked?: (
    subject: string,
    outcome: "clean" | "findings" | "unavailable",
    findings: number
  ) => void;
  inspect?: typeof inspectRenderedPage;
  checkMotion?: (input: MotionCheckInput) => Promise<{ findings: MotionFinding[] }>;
}): Promise<void> {
  const checked = checkedByRun.get(input.runKey) ?? new Map<string, string>();
  checkedByRun.set(input.runKey, checked);
  const inspect = input.inspect ?? inspectRenderedPage;
  const checkMotion = input.checkMotion ?? checkMotionPage;
  const targets = selectRenderCheckTargets(input.workspaceRoot, input.writes, checked);
  for (const target of targets) {
    const medium = pageMedium(input.workspaceRoot, target.abs, target.html);
    const undeclared = medium ? null : openedDesignMedium();
    checked.set(target.abs, target.digest);
    const structure = await assessWriteStructure(target.path, undefined, target.html, "write");
    const figures = inventedPageFigures(target.html);
    const baseDir = path.dirname(target.abs);
    const rendered = await inspect(target.html, undefined, { baseDir });
    const motion =
      medium && isMotionOutputType(medium)
        ? (await checkMotion({ html: target.html, baseDir })).findings
        : [];
    // Null = Chromium unavailable: only the structure was checked.
    if (!rendered) {
      input.onChecked?.(
        target.path,
        structure.issues.length + motion.length + figures.length + (undeclared ? 1 : 0) > 0
          ? "findings"
          : "unavailable",
        structure.issues.length + motion.length + figures.length + (undeclared ? 1 : 0)
      );
      const message = formatRenderCheckFindings(
        target.path,
        EMPTY_INSPECTION,
        structure.issues,
        motion,
        undeclared,
        figures
      );
      if (message) input.report(message);
      continue;
    }
    const inspection = medium
      ? designRenderFindings(rendered, medium)
      : { ...rendered, lowContrast: [] };
    const findings =
      (undeclared ? 1 : 0) +
      figures.length +
      structure.issues.length +
      motion.length +
      inspection.errors.length +
      inspection.overflowWidths.length +
      inspection.emptyPanels.length +
      inspection.blankWidths.length +
      inspection.failedLoads.length +
      inspection.missingFiles.length +
      inspection.blockedRequests.length +
      inspection.lowContrast.length;
    input.onChecked?.(target.path, findings > 0 ? "findings" : "clean", findings);
    const message = formatRenderCheckFindings(
      target.path,
      inspection,
      structure.issues,
      motion,
      undeclared,
      figures
    );
    if (message) input.report(message);
  }
}
