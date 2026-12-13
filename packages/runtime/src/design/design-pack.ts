import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";
import {
  DEFAULT_DESIGN_OUTPUT_TYPE,
  DESIGN_OUTPUT_TYPE_PRESENTATION,
  DESIGN_OUTPUT_TYPES,
  isDesignOutputType,
  type DesignOutputType,
  type DesignOutputTypePresentation,
  type DesignProjectFact
} from "./design-project.js";

/**
 * The staged Design tab content pack (`scripts/stage-design-pack.mjs`):
 * one reader of its `index.json` for the runtime and, through IPC, every
 * client. Resolution: `MOKUN_DESIGN_PACK_DIR`, else
 * `$MOKUN_RESOURCES/runtime/design-pack` (macOS bundle and Tauri sidecar).
 */

export interface DesignPackTemplate {
  id: string;
  outputType: DesignOutputType;
  skill: string;
  title: string;
  description: string;
  /** Paths relative to the skill root. */
  guide: string;
  example?: string;
  /** The example is a clickable multi-screen app on the prototype shell, not one page of one screen. */
  prototype?: true;
}

/** Appended to a prototype template's entry in the lists the model reads (the staged skill text carries the same words). */
export const PROTOTYPE_TEMPLATE_NOTE = "[multi-screen clickable prototype]";

export interface DesignPackSystem {
  id: string;
  title: string;
  /** The upstream category (e.g. a product field or style family), as the pack writes it. */
  category: string;
  summary: string;
  swatches: string[];
  /** A system the user imported (`design-system-library.ts`) — removable, not part of the pack. */
  imported?: true;
}

export interface DesignPackCatalog {
  /** A pack is staged: templates, systems and the output types' skills come from it. */
  available: boolean;
  /**
   * Every output type a design can declare. Without a pack all of them, with an
   * empty `skill` (the design then starts without template guidance) — creating
   * a design never depends on the pack being staged. Title, icon and tile
   * description come from `DESIGN_OUTPUT_TYPE_PRESENTATION`.
   */
  outputTypes: Array<{ id: DesignOutputType; skill: string } & DesignOutputTypePresentation>;
  /** The type a new design starts with when the user picked none — one of `outputTypes`. */
  defaultOutputType: DesignOutputType;
  templates: DesignPackTemplate[];
  designSystems: DesignPackSystem[];
}

const EMPTY_CATALOG: DesignPackCatalog = {
  available: false,
  outputTypes: DESIGN_OUTPUT_TYPES.map((id) => ({
    id,
    skill: "",
    ...DESIGN_OUTPUT_TYPE_PRESENTATION[id]
  })),
  defaultOutputType: DEFAULT_DESIGN_OUTPUT_TYPE,
  templates: [],
  designSystems: []
};

export function resolveDesignPackDir(env: NodeJS.ProcessEnv = process.env): string | null {
  const explicit = env.MOKUN_DESIGN_PACK_DIR?.trim();
  const resources = env.MOKUN_RESOURCES?.trim();
  const candidates = [
    ...(explicit ? [explicit] : []),
    ...(resources
      ? [
          path.join(resources, "runtime", "design-pack"),
          path.join(resources, "Resources", "runtime", "design-pack")
        ]
      : [])
  ];
  return candidates.find((dir) => existsSync(path.join(dir, "index.json"))) ?? null;
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");

function parseCatalog(raw: unknown): DesignPackCatalog {
  if (!isRecord(raw)) return EMPTY_CATALOG;
  const types = isRecord(raw.outputTypes) ? raw.outputTypes : {};
  const outputTypes = DESIGN_OUTPUT_TYPES.flatMap((id) => {
    const entry = types[id];
    const skill = isRecord(entry) ? text(entry.skill) : "";
    return skill ? [{ id, skill, ...DESIGN_OUTPUT_TYPE_PRESENTATION[id] }] : [];
  });
  const templates = (Array.isArray(raw.templates) ? raw.templates : []).flatMap((entry) => {
    if (!isRecord(entry) || !isDesignOutputType(entry.outputType)) return [];
    const id = text(entry.id);
    const skill = text(entry.skill);
    if (!id || !skill) return [];
    const example = text(entry.example);
    return [
      {
        id,
        outputType: entry.outputType,
        skill,
        title: text(entry.title) || id,
        description: text(entry.description),
        guide: text(entry.guide),
        ...(example ? { example } : {}),
        ...(entry.prototype === true ? { prototype: true as const } : {})
      }
    ];
  });
  const designSystems = (Array.isArray(raw.designSystems) ? raw.designSystems : []).flatMap(
    (entry): DesignPackSystem[] => {
      if (!isRecord(entry) || !text(entry.id)) return [];
      return [
        {
          id: text(entry.id),
          title: text(entry.title) || text(entry.id),
          category: text(entry.category),
          summary: text(entry.summary),
          swatches: (Array.isArray(entry.swatches) ? entry.swatches : []).filter(
            (color): color is string => typeof color === "string" && /^#[0-9A-F]{6}$/i.test(color)
          )
        }
      ];
    }
  );
  if (outputTypes.length === 0) return { ...EMPTY_CATALOG, templates, designSystems };
  // A pack that predates the default type falls back to its first type, never to a missing one.
  const defaultOutputType = outputTypes.some((t) => t.id === DEFAULT_DESIGN_OUTPUT_TYPE)
    ? DEFAULT_DESIGN_OUTPUT_TYPE
    : outputTypes[0]!.id;
  return { available: true, outputTypes, defaultOutputType, templates, designSystems };
}

let cache: { file: string; mtimeMs: number; catalog: DesignPackCatalog } | null = null;

/** The pack catalog (empty and `available: false` when no pack is staged). */
export function readDesignPackCatalog(
  dir: string | null = resolveDesignPackDir()
): DesignPackCatalog {
  if (!dir) return EMPTY_CATALOG;
  const file = path.join(dir, "index.json");
  try {
    const mtimeMs = statSync(file).mtimeMs;
    if (cache?.file === file && cache.mtimeMs === mtimeMs) return cache.catalog;
    const catalog = parseCatalog(JSON.parse(readFileSync(file, "utf8")));
    cache = { file, mtimeMs, catalog };
    return catalog;
  } catch (error) {
    noteSuppressedError("design-pack.read-catalog", error, "probe");
    return EMPTY_CATALOG;
  }
}

/** Skill package dir for an output type (`<pack>/skills/<skill>`), when staged. */
export function designPackSkillDir(
  outputType: DesignOutputType,
  dir: string | null = resolveDesignPackDir()
): string | null {
  if (!dir) return null;
  const skill = readDesignPackCatalog(dir).outputTypes.find((t) => t.id === outputType)?.skill;
  const skillDir = skill ? path.join(dir, "skills", skill) : null;
  return skillDir && existsSync(path.join(skillDir, "SKILL.md")) ? skillDir : null;
}

/**
 * Skill ids a design project keeps active: the pack skill of its output type
 * (skill id = its directory name). Empty without a fact or a staged pack.
 */
export function designProjectSkillIds(
  fact: DesignProjectFact | null | undefined,
  dir: string | null = resolveDesignPackDir()
): string[] {
  if (!fact || !dir) return [];
  const skill = readDesignPackCatalog(dir).outputTypes.find((t) => t.id === fact.outputType)?.skill;
  return skill ? [skill] : [];
}

/**
 * Skills a design project's model may load itself although they are
 * user-invoked only: an `auto` project picks its medium from the brief and
 * then follows that type's skill (`design-auto`), so every other output
 * type's pack skill is admissible there. Empty for every declared type — its
 * one skill is already active.
 */
export function designProjectAdmissibleSkillIds(
  fact: DesignProjectFact | null | undefined,
  dir: string | null = resolveDesignPackDir()
): string[] {
  if (fact?.outputType !== "auto" || !dir) return [];
  return readDesignPackCatalog(dir)
    .outputTypes.filter((t) => t.id !== "auto")
    .map((t) => t.skill);
}

/** A pack design system's `DESIGN.md` text, or null when unknown. */
export function readDesignPackSystemMarkdown(
  id: string,
  dir: string | null = resolveDesignPackDir()
): string | null {
  if (!dir || !readDesignPackCatalog(dir).designSystems.some((s) => s.id === id)) return null;
  try {
    return readFileSync(path.join(dir, "design-systems", id, "DESIGN.md"), "utf8");
  } catch (error) {
    noteSuppressedError("design-pack.read-design-system", error, "probe");
    return null;
  }
}

/** The project's design-system file: user-owned, read by the `mokun/design-system` source. */
export const PROJECT_DESIGN_SYSTEM_FILE = "DESIGN.md";

/** Files of an imported design system (`design-system-import.ts`), beside `DESIGN.md`. */
export const PROJECT_DESIGN_SYSTEM_DIR = "design-system";

/** Where "Continue in Code" writes a design hand-off inside the code folder (one subfolder per project). */
export const HANDOFF_DIR = path.join(".mokun", "design-handoff");

/**
 * Validate a design fact against the staged pack: a template must exist for
 * the declared output type, a design system must exist. Returns the reason a
 * fact is refused, or null when it is usable. Without a pack only the output
 * type is checked, so a project created while the pack is missing still opens.
 */
export function designFactProblem(
  fact: DesignProjectFact,
  catalog: DesignPackCatalog = readDesignPackCatalog()
): string | null {
  if (!catalog.available) return null;
  if (fact.template) {
    const template = catalog.templates.find((t) => t.id === fact.template);
    if (!template) return `unknown design template: ${fact.template}`;
    if (template.outputType !== fact.outputType) {
      return `template ${fact.template} is a ${template.outputType} template, not ${fact.outputType}`;
    }
  }
  if (fact.designSystem && !catalog.designSystems.some((s) => s.id === fact.designSystem)) {
    return `unknown design system: ${fact.designSystem}`;
  }
  return null;
}

/** Test seam: forget the cached catalog. */
export function resetDesignPackCacheForTests(): void {
  cache = null;
}
