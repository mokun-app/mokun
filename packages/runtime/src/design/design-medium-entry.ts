import { existsSync, statSync } from "node:fs";
import path from "node:path";

import {
  getArtifactCraftDoctrine,
  isSpecRendererCraftFamily,
  normalizeArtifactCraftFamily
} from "./artifact-craft-policy.js";
import { PAGE_DRAFTING_RULE } from "./page-drafting-rule.js";
import { designSkillsServeChat } from "../agent/policy/harness-strictness.js";
import type { ServingClass } from "../contracts/task-shape.js";
import type { OpenedSkill } from "../skills/types.js";
import { scaleToolBudget } from "../utils/tool-call-context.js";
import { latinEquivalentCutIndex, latinEquivalentLength } from "../utils/text-segmentation.js";
import { hasChatProjectDesignSystem } from "./design-project-fact.js";
import { PAGE_MEDIUM_ATTRIBUTE } from "../tools/artifact/page-medium.js";
import { PROTOTYPE_TEMPLATE_NOTE, readDesignPackCatalog } from "./design-pack.js";
import { type DesignProjectFact } from "../tools/artifact/design-project.js";
import { isDesignOutputType, type DesignOutputType } from "../contracts/design-output-type.js";

/**
 * The design medium entry of `get_artifact_craft`: a plain chat names a medium
 * and the tool result carries that medium's Design-pack skill. The skill is
 * opened (readable with `read_skill_file`), never activated, so the system
 * prefix stays as it was.
 */
export interface DesignMediumEntryDeps {
  /** Live read of the user's switch. */
  enabled: () => boolean;
  openSkill: (skillId: string) => OpenedSkill | null;
  servingClass: () => ServingClass | undefined;
}

/** Whether the chat opens design skills now: the user's switch, where the serving class allows it. */
export function mediumEntryOpen(
  deps: Pick<DesignMediumEntryDeps, "enabled" | "servingClass"> | undefined
): boolean {
  return deps !== undefined && deps.enabled() && designSkillsServeChat(deps.servingClass());
}

/**
 * Whole-body ceiling at the core default window: the largest pack skill is
 * about 17 KB, with room for expanded path placeholders.
 * @provenance derived
 */
const FULL_SKILL_BASE_CHARS = 24_000;

/**
 * Template list ceiling at the default window: about forty short entries, the
 * largest medium having 59.
 * @provenance design
 */
const TEMPLATE_LIST_BASE_CHARS = 4_000;

/** Media with their own design-system or routing role, never a plain-chat page medium. */
const NOT_A_PAGE_MEDIUM: ReadonlySet<DesignOutputType> = new Set(["auto", "design_system"]);

/** The medium a `get_artifact_craft` argument names, or null (an old family name, a typo). */
export function resolveEntryMedium(input: unknown): DesignOutputType | null {
  if (typeof input !== "string") return null;
  const key = input
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  return isDesignOutputType(key) && !NOT_A_PAGE_MEDIUM.has(key) ? key : null;
}

/** Split markdown at its headings (outside code fences) into sections that keep their text. */
function splitSections(text: string): string[] {
  const sections: string[] = [];
  let current: string[] = [];
  let inFence = false;
  for (const line of text.split("\n")) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    if (!inFence && current.length > 0 && /^#{1,3}\s/.test(line)) {
      sections.push(current.join("\n"));
      current = [];
    }
    current.push(line);
  }
  if (current.length > 0) sections.push(current.join("\n"));
  return sections;
}

/** The whole sections that fit `budget`; a first section over it is cut at a paragraph break. */
function fitSections(text: string, budget: number): { text: string; cut: boolean } {
  if (latinEquivalentLength(text) <= budget) return { text, cut: false };
  const kept: string[] = [];
  let used = 0;
  for (const section of splitSections(text)) {
    const size = latinEquivalentLength(section) + 1;
    if (used + size > budget) break;
    kept.push(section);
    used += size;
  }
  if (kept.length > 0) return { text: kept.join("\n"), cut: true };
  const head = text.slice(0, latinEquivalentCutIndex(text, budget));
  const paragraph = head.lastIndexOf("\n\n");
  return { text: (paragraph > 0 ? head.slice(0, paragraph) : head).trimEnd(), cut: true };
}

/** The lines that fit `budget`, and how many were left out. */
function fitLines(lines: readonly string[], budget: number): { lines: string[]; omitted: number } {
  const kept: string[] = [];
  let used = 0;
  for (const line of lines) {
    used += latinEquivalentLength(line) + 1;
    if (used > budget) break;
    kept.push(line);
  }
  return { lines: kept, omitted: lines.length - kept.length };
}

const PATH_TOKEN = /^[\w][\w./-]*\.[a-z0-9]+$/i;

function isFile(file: string): boolean {
  return existsSync(file) && statSync(file).isFile();
}

/** The skill's own files, as its text names them: backticked package-relative paths that exist. */
function namedSkillFiles(body: string, sourceDir: string): string[] {
  const found = new Set<string>();
  for (const [, token] of body.matchAll(/`([^`\s]+)`/g)) {
    if (!PATH_TOKEN.test(token!) || token!.includes("..") || token === "SKILL.md") continue;
    if (isFile(path.join(sourceDir, token!))) found.add(token!);
  }
  return [...found];
}

/** Template titles of the medium, each with the guide path to read. */
function templateLines(medium: DesignOutputType, skillId: string): string[] {
  return readDesignPackCatalog()
    .templates.filter((t) => t.outputType === medium && t.skill === skillId)
    .map((t) => `${t.title} — ${t.guide}${t.prototype ? ` ${PROTOTYPE_TEMPLATE_NOTE}` : ""}`);
}

export interface MediumEntryInput {
  medium: DesignOutputType;
  workspaceRoot: string;
  deps: DesignMediumEntryDeps;
}

/**
 * The tool result for a medium that has a pack skill, or null (no pack, no
 * skill for the medium, skill disabled) so the caller serves the craft
 * doctrine instead.
 */
export function buildMediumEntryResult(input: MediumEntryInput): Record<string, unknown> | null {
  const { medium, deps } = input;
  const skillId = readDesignPackCatalog().outputTypes.find((t) => t.id === medium)?.skill;
  const opened = skillId ? deps.openSkill(skillId) : null;
  if (!skillId || !opened) return null;

  const fitted = fitSections(opened.body, scaleToolBudget(FULL_SKILL_BASE_CHARS));
  const files = namedSkillFiles(opened.body, opened.sourceDir);
  const templates = fitLines(
    templateLines(medium, skillId),
    scaleToolBudget(TEMPLATE_LIST_BASE_CHARS)
  );
  // The skill sends its reader to the family doctrine for spec conventions;
  // serving it here keeps that call from coming back to the skill.
  const family = opened.body.includes("get_artifact_craft")
    ? normalizeArtifactCraftFamily(medium)
    : null;

  return {
    success: true,
    medium,
    skill_id: opened.id,
    // Ahead of the instructions, so it is read before the first write: an
    // unmarked page is judged by the app-page rubric instead of the medium's.
    marker: `Open every page of this medium with <html lang="…" ${PAGE_MEDIUM_ATTRIBUTE}="${medium}">`,
    drafting: PAGE_DRAFTING_RULE,
    instructions: fitted.text,
    ...(fitted.cut
      ? {
          truncated: true,
          rest: `The rest is in SKILL.md: read_skill_file with skill_id "${opened.id}" and path "SKILL.md".`
        }
      : {}),
    ...(files.length > 0 ? { files: files.map((file) => ({ path: file })) } : {}),
    ...(templates.lines.length > 0
      ? {
          templates: templates.lines,
          ...(templates.omitted > 0 ? { templates_omitted: templates.omitted } : {})
        }
      : {}),
    ...(family ? { craft: getArtifactCraftDoctrine(family) } : {}),
    design_system: hasChatProjectDesignSystem(input.workspaceRoot)
      ? "this chat's project has a design system — follow the [DESIGN SYSTEM] notice"
      : "none — commit to a small, consistent system and say so",
    message: `Design skill for ${medium}. Calling get_artifact_craft with this medium again returns the same, and reopens the skill's files.`
  };
}

/**
 * A Design project asking for a page medium already holds that medium's
 * skill (structurally, or through `load_skill` in an `auto` design), so the
 * answer points there instead of serving a second, older doctrine. Null for a
 * spec-renderer medium, whose doctrine the skills themselves fetch.
 */
export function designProjectMediumResult(
  fact: DesignProjectFact,
  medium: DesignOutputType
): Record<string, unknown> | null {
  const family = normalizeArtifactCraftFamily(medium);
  if (family && isSpecRendererCraftFamily(family)) return null;
  if (fact.outputType !== "auto") {
    return {
      success: true,
      medium,
      message: `This design's ${fact.outputType} skill is already active in this chat: follow it — it is the craft guide here.`
    };
  }
  const skillId = readDesignPackCatalog().outputTypes.find((t) => t.id === medium)?.skill;
  return skillId
    ? {
        success: true,
        medium,
        skill_id: skillId,
        message: `In this design the medium's skill is the craft guide: load it with load_skill "${skillId}" and follow it.`
      }
    : null;
}
