/**
 * Skills that ship their own visual output pipeline (HTML decks, branded
 * presentations, dashboard builders, etc.) so Mokun does not also auto-enable
 * the generic artifact tool group — that bloats context without helping.
 *
 * Ownership is declared (`owns_output` frontmatter) or a fact of the package:
 * it ships HTML/CSS under the Agent Skills `assets/` or `templates/` folders.
 * What counts as the skill's intermediate files (`intermediate_files`) and which
 * output kinds it keeps out of the workspace (`denied_outputs`) is only ever what
 * its frontmatter declares; a skill without the fields is treated neutrally.
 */

import { readdirSync } from "node:fs";
import path from "node:path";
import { noteSuppressedError } from "../utils/unknown-error.js";

export interface SkillOutputPolicyInput {
  /** `owns_output` frontmatter (bool or output kind string), else the package fact. */
  ownsOutput?: boolean | string | undefined;
  /** `intermediate_files` globs: the skill's working copies, left out of the files a turn reports. */
  intermediateFiles?: readonly string[] | undefined;
  /** `denied_outputs` kinds: output the skill keeps under `skill_output/`. */
  deniedOutputs?: readonly SkillDeniedOutput[] | undefined;
}

/** Output kinds a skill can ask Mokun to keep under `skill_output/`. */
export type SkillDeniedOutput = "html";

function declaredList(raw: unknown): string[] {
  const items = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(",") : [];
  return items.flatMap((item) => (typeof item === "string" && item.trim() ? [item.trim()] : []));
}

/** `intermediate_files` frontmatter: a glob or a list of globs; anything else is ignored. */
export function parseIntermediateFiles(raw: unknown): string[] | undefined {
  const globs = declaredList(raw).map((glob) => glob.replace(/\\/g, "/"));
  return globs.length > 0 ? globs : undefined;
}

/** `denied_outputs` frontmatter: known kinds only; unknown entries are ignored. */
export function parseDeniedOutputs(raw: unknown): SkillDeniedOutput[] | undefined {
  const kinds = declaredList(raw)
    .map((kind) => kind.toLowerCase())
    .filter((kind): kind is SkillDeniedOutput => kind === "html");
  return kinds.length > 0 ? [...new Set(kinds)] : undefined;
}

const TEMPLATE_DIRS = ["assets", "templates"];
const TEMPLATE_EXTENSIONS = new Set([".html", ".htm", ".css"]);
/** Folder levels searched below `assets/` / `templates/`. @provenance cap */
const MAX_TEMPLATE_DEPTH = 4;

function hasTemplateFile(dir: string, depth: number): boolean {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    noteSuppressedError("skill-output-policy.hasTemplateFile", error, "probe");
    return false;
  }
  return entries.some((entry) =>
    entry.isFile()
      ? TEMPLATE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())
      : entry.isDirectory() &&
        entry.name !== "node_modules" &&
        depth < MAX_TEMPLATE_DEPTH &&
        hasTemplateFile(path.join(dir, entry.name), depth + 1)
  );
}

/** The package carries HTML/CSS templates it fills in — its deliverable is its own page, not an artifact. */
export function skillPackageShipsVisualTemplates(sourceDir: string): boolean {
  return TEMPLATE_DIRS.some((name) => hasTemplateFile(path.join(sourceDir, name), 1));
}

/** True when this skill provides its own deliverable instead of Mokun artifacts. */
export function skillOwnsVisualOutput(skill: SkillOutputPolicyInput): boolean {
  const raw = skill.ownsOutput;
  if (raw === false || raw === "false") return false;
  return raw === true || raw === "true" || (typeof raw === "string" && raw.trim() !== "");
}

/** True when any active skill owns visual output — suppress generic artifact tools. */
export function activeSkillsSuppressArtifactTools(skills: SkillOutputPolicyInput[]): boolean {
  return skills.some(skillOwnsVisualOutput);
}

/** The intermediate-file globs every active skill declared. */
export function activeSkillIntermediateFiles(skills: readonly SkillOutputPolicyInput[]): string[] {
  return [...new Set(skills.flatMap((skill) => skill.intermediateFiles ?? []))];
}

/** The output kinds any active skill declared it denies. */
export function activeSkillDeniedOutputs(
  skills: readonly SkillOutputPolicyInput[]
): SkillDeniedOutput[] {
  return [...new Set(skills.flatMap((skill) => skill.deniedOutputs ?? []))];
}

export interface ActiveSkillOutputPolicy {
  suppressArtifactTools: boolean;
  intermediateFiles: string[];
  deniedOutputs: SkillDeniedOutput[];
}

/** What the active skills' declarations ask of Mokun: output ownership, intermediate files, denied kinds. */
export function activeSkillOutputPolicy(
  skills: readonly SkillOutputPolicyInput[]
): ActiveSkillOutputPolicy {
  return {
    suppressArtifactTools: activeSkillsSuppressArtifactTools([...skills]),
    intermediateFiles: activeSkillIntermediateFiles(skills),
    deniedOutputs: activeSkillDeniedOutputs(skills)
  };
}
