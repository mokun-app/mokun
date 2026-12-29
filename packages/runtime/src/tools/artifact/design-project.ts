import { isAbsolute } from "node:path";

import { normalizeLineageSource, type LineageSource } from "./artifact-lineage.js";
import { latinEquivalentCutIndex } from "../../utils/text-segmentation.js";
import { type DesignOutputType, isDesignOutputType } from "../../contracts/design-output-type.js";

/**
 * The type a new design starts with when the user picked none: the model
 * decides the medium from the brief (skill `design-auto`). Served as the
 * catalog's `defaultOutputType`, so no client falls back to "first".
 */
export const DEFAULT_DESIGN_OUTPUT_TYPE: DesignOutputType = "auto";

/** Model-facing name of an output type (English, like the rest of the system text). */
export const DESIGN_OUTPUT_TYPE_NAMES: Readonly<Record<DesignOutputType, string>> = {
  auto: "not preset — you choose the medium from the brief",
  deck: "slide deck",
  app_mockup: "app mockup",
  website: "website",
  document: "designed document",
  dashboard: "dashboard",
  research: "research report",
  wireframe: "wireframe",
  animation: "animation",
  object_3d: "3D object",
  resume: "résumé",
  html_email: "HTML email",
  color_type: "color and type pairing",
  design_system: "design system",
  blank: "free-form page"
};

export interface DesignOutputTypePresentation {
  title: string;
  /** Phosphor id from the shared project icon catalog. */
  icon: string;
  /** One sentence of microcopy for the template tile (tooltip / subtitle). */
  description: string;
}

/**
 * Client presentation of each output type, served in the pack catalog so
 * every client shows the same tile — no per-client label tables.
 */
export const DESIGN_OUTPUT_TYPE_PRESENTATION: Readonly<
  Record<DesignOutputType, DesignOutputTypePresentation>
> = {
  auto: {
    title: "Auto",
    icon: "sparkle",
    description: "Mokun picks the medium that fits your brief."
  },
  deck: {
    title: "Slides",
    icon: "presentation-chart",
    description: "A 16:9 slide deck in one HTML file, ready to present or export."
  },
  app_mockup: {
    title: "Mobile app",
    icon: "rocket-launch",
    description: "App screens and flows in a realistic phone, tablet or desktop frame."
  },
  website: {
    title: "Website",
    icon: "globe",
    description: "A responsive landing page or website, from phone to desktop."
  },
  document: {
    title: "Document",
    icon: "file-text",
    description: "A designed long-form page or report that prints cleanly."
  },
  dashboard: {
    title: "Dashboard",
    icon: "chart-bar",
    description: "A data dashboard drawn from your numbers or clear sample data."
  },
  research: {
    title: "Research",
    icon: "magnifying-glass",
    description: "A researched report page with every source cited and linked."
  },
  wireframe: {
    title: "Wireframe",
    icon: "pencil-simple",
    description: "Low-fidelity screens and user flows on a whiteboard."
  },
  animation: {
    title: "Animation",
    icon: "video",
    description: "An animated scene or motion piece in HTML, CSS and JavaScript."
  },
  object_3d: {
    title: "3D object",
    icon: "planet",
    description: "A 3D object or scene in the page that you can orbit and inspect."
  },
  resume: {
    title: "Résumé",
    icon: "briefcase",
    description: "A one- or two-page résumé that looks sharp on screen and paper."
  },
  html_email: {
    title: "HTML email",
    icon: "envelope",
    description: "An email built with tables and inline CSS that survives every inbox."
  },
  color_type: {
    title: "Color + type pairing",
    icon: "paint-brush",
    description: "A palette and type pairing laid out as a specimen board."
  },
  design_system: {
    title: "Design system",
    icon: "palette",
    description: "Colors, type and components captured from a site, code or screens."
  },
  blank: {
    title: "Blank",
    icon: "note-pencil",
    description: "A free-form page with no preset — the brief decides everything."
  }
};

export interface DesignProjectFact {
  outputType: DesignOutputType;
  /** Pack template id (`index.json` `templates[].id`); only for output types the pack has templates for. */
  template?: string;
  /** Pack design-system id whose `DESIGN.md` was copied into the project root. */
  designSystem?: string;
  /**
   * Title of a design system the user imported (`design-system-import.ts`);
   * set only by the import, never together with `designSystem`.
   */
  importedDesignSystem?: string;
  /**
   * The design folder this design belongs to (`design-folders.ts` in the CLI);
   * absent = a loose design. Set only by creating inside a folder and by
   * moving, never by a plain fact edit.
   */
  folderId?: string;
  /**
   * `true`: the user chose this design's system themselves, so the folder's
   * system never replaces it. Absent or `false`: the folder's system is
   * copied in whenever it changes. A client edit sends `false` to say "use
   * the folder's system again".
   */
  ownDesignSystem?: boolean;
  /**
   * What the design was started from (`openInDesign`: a chat page, with its
   * project, chat and page ref — what makes a second "Open in Design" of it a
   * duplicate and what a hand-off preselects; `openRepoInDesign`: a workspace,
   * with the seeded page as `ref`). The same source the seeded page's lineage
   * names. Server-set, never a client edit.
   */
  origin?: LineageSource;
  /**
   * Absolute path of the code workspace whose design system this design holds
   * (`openRepoInDesign`; the workspace stays attached read-only). Server-set,
   * and dropped the moment the design takes another system.
   */
  repoSystem?: string;
}

const PACK_ID = /^[a-z0-9][a-z0-9-]{0,79}$/;

/** A folder id names one directory — never a path (slugs keep letters of every script). */
const FOLDER_ID = /^[^\\/\0]{1,200}$/u;

/**
 * Display cap for a title a fact carries — an imported system's, an origin page's (dump size, not a window size).
 * @provenance cap
 */
const MAX_IMPORTED_TITLE_LATIN_CHARS = 120;

/**
 * Longest workspace path a fact carries (a path limit of the platforms, not a window size).
 * @provenance external
 */
const MAX_REPO_PATH_CHARS = 4096;

/**
 * A design starts from a chat page (with its project) or a workspace. A record
 * from before sources had a kind is a chat's `origin`; a `workspaceSource` (the
 * workspace and `page`) is read as a workspace origin.
 */
function normalizeOrigin(raw: unknown, legacyWorkspace: unknown): LineageSource | undefined {
  const source = normalizeLineageSource(raw);
  if (source?.kind === "chat" && source.projectId) return source;
  if (source?.kind === "workspace") return source;
  if (source || !legacyWorkspace || typeof legacyWorkspace !== "object") return undefined;
  const { path: root, page } = legacyWorkspace as Record<string, unknown>;
  return normalizeLineageSource({ kind: "workspace", path: root, ref: page }) ?? undefined;
}

/** Whitelist a client- or disk-provided design fact; anything malformed reads as "not a design project". */
export function normalizeDesignProjectFact(raw: unknown): DesignProjectFact | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (!isDesignOutputType(record.outputType)) return null;
  const template =
    typeof record.template === "string" && PACK_ID.test(record.template)
      ? record.template
      : undefined;
  const designSystem =
    typeof record.designSystem === "string" && PACK_ID.test(record.designSystem)
      ? record.designSystem
      : undefined;
  const importedRaw =
    !designSystem && typeof record.importedDesignSystem === "string"
      ? record.importedDesignSystem.replace(/\s+/g, " ").trim()
      : "";
  const importedDesignSystem = importedRaw.slice(
    0,
    latinEquivalentCutIndex(importedRaw, MAX_IMPORTED_TITLE_LATIN_CHARS)
  );
  const folderId =
    typeof record.folderId === "string" &&
    FOLDER_ID.test(record.folderId) &&
    record.folderId !== "." &&
    record.folderId !== ".."
      ? record.folderId
      : undefined;
  const origin = normalizeOrigin(record.origin, record.workspaceSource);
  const repoSystem =
    typeof record.repoSystem === "string" &&
    record.repoSystem.length <= MAX_REPO_PATH_CHARS &&
    isAbsolute(record.repoSystem)
      ? record.repoSystem
      : undefined;
  return {
    outputType: record.outputType,
    ...(template ? { template } : {}),
    ...(designSystem ? { designSystem } : {}),
    ...(importedDesignSystem ? { importedDesignSystem } : {}),
    ...(folderId ? { folderId } : {}),
    ...(typeof record.ownDesignSystem === "boolean"
      ? { ownDesignSystem: record.ownDesignSystem }
      : {}),
    ...(origin ? { origin } : {}),
    ...(repoSystem ? { repoSystem } : {})
  };
}

/**
 * Where a seeded design's page came from. "Open in Design" sends no first
 * message on its own, so this line is how the model learns the page is
 * already there when the user writes.
 */
function originLine(origin: LineageSource | undefined): string {
  if (origin?.kind === "chat") {
    const page = origin.title ? `the page “${origin.title}”` : "a page";
    return `Started from ${page} copied in from a chat; the copy is among the first chat's artifacts.`;
  }
  if (origin?.kind === "workspace" && origin.ref) {
    return `Started from the page ${origin.ref} of the attached code workspace; the copy is among the first chat's artifacts.`;
  }
  return "";
}

/**
 * How a design is drafted, told with the project and so before any skill is read: a model that composes the
 * page in its thinking writes it twice, and the preview stays empty meanwhile. One sentence saying so did not
 * change that; the four points do.
 */
export const DESIGN_DRAFTING_RULE = `Design on the page, not in your head. The preview shows every write, and the render check and a screenshot tell you more than any calculation.
- Decide the direction in a few lines, then write. Never compose markup, styles or scripts in your thinking: what you would draft there goes straight into the file.
- Write the page in parts: head, tokens and the first screen or slide first, then one section, screen or slide per call. The first part is on the page before you plan the last one.
- Do not work out text widths, line breaks, contrast or positions by hand: write, look at the screenshot, correct what is wrong.
- Read only the guide files the next step needs, several in one call.`;

/**
 * The design line of the chat workspace summary. Stable per project, so it
 * sits in the prefix without per-turn bytes; the design system itself arrives
 * through the `mokun/design-system` context source.
 */
export function designProjectSummaryLine(fact: DesignProjectFact): string {
  return [
    `Design project (output: ${DESIGN_OUTPUT_TYPE_NAMES[fact.outputType]}) — the preview beside the chat shows your artifacts live.`,
    fact.template
      ? `Template: ${fact.template} — the design's first chat starts with its example as artifacts/${fact.template}/${fact.template}.html (assets beside it); its guide is templates/${fact.template}/GUIDE.md in the active design skill.`
      : "",
    originLine(fact.origin),
    fact.designSystem
      ? `Design system: ${fact.designSystem} (DESIGN.md in the conversation).`
      : fact.importedDesignSystem
        ? `Design system: ${fact.importedDesignSystem}, imported by the user (DESIGN.md in the conversation).`
        : "Design system: none chosen — follow the template's own look."
  ]
    .filter(Boolean)
    .join(" ");
}
