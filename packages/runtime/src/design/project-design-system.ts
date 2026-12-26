import { lstatSync, readdirSync, type Stats } from "node:fs";
import path from "node:path";

import { createHash } from "node:crypto";

import { chatProjectRootOf } from "../workspace/chat-session-layout.js";
import { cutDesignSystemText } from "./design-system-text-cut.js";
import { readPlainWorkspaceFile } from "../utils/harness-fs.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  HANDOFF_DIR,
  PROJECT_DESIGN_SYSTEM_DIR,
  PROJECT_DESIGN_SYSTEM_FILE
} from "./design-pack.js";
import { readDesignProjectFact } from "../tools/artifact/page-medium.js";
import {
  readDesignSystemComponents,
  type DesignSystemComponents
} from "./design-system-component-summary.js";
import { latestSystemDrift, readSystemSync, type SystemDrift } from "./design-system-drift.js";
import { readDesignSystemIcons } from "./design-system-icons.js";
import { readOfficeTemplate, type ProjectOfficeTemplate } from "./project-office-template.js";
import {
  readDesignSystemFolderTheme,
  readProjectDesignSystemTheme
} from "./design-system-theme-source.js";
import type {
  DesignThemeColorRole,
  ProjectDesignSystemTheme
} from "./design-system-theme-types.js";
import {
  listFiles,
  tokensOf,
  topLevelStylesheets,
  type ProjectDesignSystemFiles,
  type ProjectDesignSystemTokens
} from "./project-design-system-files.js";

/**
 * A design system for the `mokun/design-system` history source. On the chat
 * surface it is the `DESIGN.md` in the chat project's root, written by the
 * Design tab (a pack system the user picked) or by the user. On the code
 * surface a `DESIGN.md` is ordinary documentation unless a `design-system/`
 * folder sits beside it (`loadCodeDesignSystem`).
 */

/**
 * Dump-size cap in Latin-character equivalents (~4k tokens, not a window
 * size): a pack system is ~3 kB; a long user file is cut.
 * @provenance cap
 */
export const MAX_DESIGN_SYSTEM_LATIN_CHARS = 16_000;

/**
 * Bytes of `DESIGN.md` read before it is cut to the dump size; a larger file is not a design system.
 * @provenance cap
 */
export const MAX_DESIGN_SYSTEM_FILE_BYTES = 4 * 1024 * 1024;

export interface ProjectDesignSystem {
  /** Changes whenever the file changes (mtime + size). */
  version: string;
  /**
   * Code surface only: the folder holding `DESIGN.md`, relative to the
   * workspace root and `/`-separated (`""` = the root itself).
   */
  codeDir?: string;
  /** Code surface only: the system sits in a Design hand-off folder, which the next hand-off replaces. */
  handoff?: true;
  content: string;
  truncated: boolean;
  /** Absolute path of `DESIGN.md` — where the model reads what the cut left out. */
  designPath?: string;
  /** Headings of the sections the cut left out, in file order (bounded). */
  omittedSections?: string[];
  /** The project's declared output type (a disk fact) — some media cannot follow the page rules. */
  outputType?: string;
  /** `<project>/design-system/` when the system brought files (tokens, fonts, stylesheets, images). */
  filesDir?: string;
  /**
   * Its stylesheets (top-level `.css` files of `filesDir`, e.g. a pack system's
   * `tokens.css` with the tokens as CSS custom properties), relative to it.
   */
  stylesheets?: string[];
  /** Every other file of `filesDir` by kind, relative to it (bounded listing). */
  files?: ProjectDesignSystemFiles;
  /** The icon set (`icons.json`): how many icons, where they are listed and the contact sheets that show them. */
  icons?: { count: number; file: string; sheets?: string[] };
  /** The slides of a sample deck as components (`components.json`): count, sections and where they are listed. */
  components?: Pick<
    DesignSystemComponents,
    "count" | "file" | "sections" | "items" | "byLayout" | "picturePattern" | "htmlPattern" | "code"
  >;
  /** Token identifiers by role, from the system's token file — what a page writes as `var(--x)`. */
  tokens?: ProjectDesignSystemTokens;
  /** The slide layouts of a system imported from an Office template (`office-template.json`). */
  officeTemplate?: ProjectOfficeTemplate;
  /** What the newest sync of the system's source changed (`design-system-drift.ts`); part of the version, so the notice tells it once. */
  drift?: SystemDrift;
}

/**
 * Output types that cannot link a stylesheet or use custom properties: their own
 * skill says how the tokens are written (HTML email inlines the values).
 */
export const NO_STYLESHEET_OUTPUT_TYPES: ReadonlySet<string> = new Set(["html_email"]);

/** Roles in the order a page reaches for them. */
export const NOTICE_COLOR_ROLES: readonly DesignThemeColorRole[] = [
  "bg",
  "surface",
  "fg",
  "fg-2",
  "muted",
  "border",
  "accent",
  "accent-on",
  "success",
  "success-on",
  "warn",
  "warn-on",
  "danger",
  "danger-on",
  "focus"
];

interface DesignSystemSource {
  /** The folder holding `DESIGN.md` (and `design-system/` beside it). */
  root: string;
  stat: Stats;
  /** Read only for the system that is built. */
  theme: () => ProjectDesignSystemTheme | null;
  outputType: string | undefined;
  /** Set on the code surface. */
  code?: { dir: string; handoff: boolean };
  /** Chat surface: the design's last source sync. */
  drift?: SystemDrift;
}

/** A hash of everything the notice tells beyond `DESIGN.md` itself, so a change of it is a new version. */
function noticeDigest(told: {
  files: ProjectDesignSystemFiles | undefined;
  tokens: ProjectDesignSystemTokens | undefined;
  officeTemplate: ProjectOfficeTemplate | undefined;
  outputType: string | undefined;
  icons: ReturnType<typeof readDesignSystemIcons>;
  components: DesignSystemComponents | null;
  code: DesignSystemSource["code"];
  drift: SystemDrift | undefined;
}): string {
  const { files, tokens, officeTemplate, outputType, icons, components, code, drift } = told;
  // Font files a system gains later (fetched for its families) keep the
  // version: the notice names families, which do not change.
  return createHash("sha256")
    .update(
      JSON.stringify([
        files
          ? { ...files, fonts: files.fonts.filter((font) => font.family === undefined).length }
          : null,
        tokens ?? null,
        // The notice tells an Office template by the medium, so the medium is part of its version.
        ...(officeTemplate ? [officeTemplate, outputType ?? null] : []),
        ...(icons ? [icons] : []),
        // The notice names the components and their sections, so they are part of its version.
        ...(components ? [{ ...components, files: undefined }] : []),
        // The notice names the system's workspace path, so a newer hand-off folder is a new version.
        ...(code ? [code] : []),
        // The notice names what the last sync changed, so a later sync is a new version.
        ...(drift ? [drift] : [])
      ])
    )
    .digest("hex")
    .slice(0, 12);
}

const iconsSummary = (
  icons: NonNullable<ReturnType<typeof readDesignSystemIcons>>
): NonNullable<ProjectDesignSystem["icons"]> => ({
  count: icons.count,
  file: icons.file,
  ...(icons.sheets ? { sheets: icons.sheets } : {})
});

const componentsSummary = (
  components: DesignSystemComponents
): NonNullable<ProjectDesignSystem["components"]> => ({
  count: components.count,
  file: components.file,
  sections: components.sections,
  items: components.items,
  byLayout: components.byLayout,
  ...(components.code ? { code: components.code } : {}),
  ...(components.picturePattern ? { picturePattern: components.picturePattern } : {}),
  ...(components.htmlPattern ? { htmlPattern: components.htmlPattern } : {})
});

function buildDesignSystem(source: DesignSystemSource): ProjectDesignSystem | null {
  const { root, stat, theme, outputType, code, drift } = source;
  try {
    const read = readPlainWorkspaceFile(
      root,
      PROJECT_DESIGN_SYSTEM_FILE,
      MAX_DESIGN_SYSTEM_FILE_BYTES
    );
    if (!read.ok) return null;
    const raw = read.text;
    if (!raw.trim()) return null;
    const { content, omittedSections } = cutDesignSystemText(raw, MAX_DESIGN_SYSTEM_LATIN_CHARS);
    const filesDir = path.join(root, PROJECT_DESIGN_SYSTEM_DIR);
    const hasFiles = plainDirectoryExists(filesDir);
    const stylesheets = hasFiles ? topLevelStylesheets(filesDir) : [];
    const { tokens, fontFamilyOf } = tokensOf(theme());
    const officeTemplate = hasFiles ? readOfficeTemplate(filesDir) : undefined;
    const icons = hasFiles ? readDesignSystemIcons(filesDir) : null;
    const components = hasFiles
      ? readDesignSystemComponents(filesDir, new Set(readSystemSync(root).pending))
      : null;
    const files = hasFiles
      ? listFiles(
          filesDir,
          stylesheets,
          fontFamilyOf,
          new Set([
            ...(officeTemplate?.pictureFiles ?? []),
            ...(icons?.files ?? []),
            ...(icons?.sheets ?? []),
            ...(components?.files ?? [])
          ])
        )
      : undefined;
    const digest = noticeDigest({
      files,
      tokens,
      officeTemplate,
      outputType,
      icons,
      components,
      code,
      drift
    });
    return {
      version: `${stat.mtimeMs}:${stat.size}${hasFiles ? ":files" : ""}${
        stylesheets.length > 0 ? `:${stylesheets.join(",")}` : ""
      }:${digest}`,
      content,
      truncated: content.length < raw.length,
      designPath: path.join(root, PROJECT_DESIGN_SYSTEM_FILE),
      ...(code ? { codeDir: code.dir, ...(code.handoff ? { handoff: true as const } : {}) } : {}),
      ...(omittedSections.length > 0 ? { omittedSections } : {}),
      ...(outputType ? { outputType } : {}),
      ...(hasFiles ? { filesDir } : {}),
      ...(stylesheets.length > 0 ? { stylesheets } : {}),
      ...(files ? { files } : {}),
      ...(icons ? { icons: iconsSummary(icons) } : {}),
      ...(components ? { components: componentsSummary(components) } : {}),
      ...(tokens ? { tokens } : {}),
      ...(officeTemplate ? { officeTemplate } : {}),
      ...(drift ? { drift } : {})
    };
  } catch (error) {
    noteSuppressedError("project-design-system.load-project-design-system", error, "best-effort");
    return null;
  }
}

/** A link is not a design-system file: a cloned repo could point it at any file the runtime can read. */
const fileStat = (file: string): Stats | null => {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  return stat?.isFile() ? stat : null;
};

const plainDirectoryExists = (dir: string): boolean =>
  lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() === true;

const driftOf = (root: string): { drift?: SystemDrift } => {
  const drift = latestSystemDrift(root);
  return drift ? { drift } : {};
};

/** The project design system of a chat workspace root, or null when there is none. */
export function loadProjectDesignSystem(workspaceRoot: string): ProjectDesignSystem | null {
  const root = chatProjectRootOf(workspaceRoot);
  const stat = fileStat(path.join(root, PROJECT_DESIGN_SYSTEM_FILE));
  if (!stat) return null;
  return buildDesignSystem({
    root,
    stat,
    theme: () => readProjectDesignSystemTheme(workspaceRoot),
    outputType: readDesignProjectFact(workspaceRoot)?.outputType,
    ...driftOf(root)
  });
}

/**
 * Where a code workspace keeps a design system. A `DESIGN.md` there is
 * ordinary documentation unless a `design-system/` folder sits beside it, so
 * that folder is the evidence (never the file's words): the workspace root
 * first, else the newest hand-off folder. A few `stat`s, no tree walk.
 */
function codeDesignSystemSource(workspaceRoot: string): DesignSystemSource | null {
  const beside = (
    root: string
  ): Pick<DesignSystemSource, "root" | "stat" | "theme" | "outputType"> | null => {
    const stat = fileStat(path.join(root, PROJECT_DESIGN_SYSTEM_FILE));
    return stat && plainDirectoryExists(path.join(root, PROJECT_DESIGN_SYSTEM_DIR))
      ? { root, stat, theme: () => readDesignSystemFolderTheme(root), outputType: undefined }
      : null;
  };
  const own = beside(workspaceRoot);
  if (own) return { ...own, code: { dir: "", handoff: false } };
  const handoffRoot = path.join(workspaceRoot, HANDOFF_DIR);
  let folders: string[];
  try {
    folders = readdirSync(handoffRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch (error) {
    noteSuppressedError("project-design-system.code-design-system.handoffs", error, "probe");
    return null;
  }
  const found = folders.flatMap((name) => {
    const system = beside(path.join(handoffRoot, name));
    return system ? [{ name, system }] : [];
  });
  found.sort(
    (a, b) => b.system.stat.mtimeMs - a.system.stat.mtimeMs || a.name.localeCompare(b.name)
  );
  const newest = found[0];
  return newest
    ? {
        ...newest.system,
        code: { dir: [...HANDOFF_DIR.split(path.sep), newest.name].join("/"), handoff: true }
      }
    : null;
}

/** The design system of a code workspace (`codeDesignSystemSource`), or null when it has none. */
export function loadCodeDesignSystem(workspaceRoot: string): ProjectDesignSystem | null {
  const source = codeDesignSystemSource(workspaceRoot);
  return source ? buildDesignSystem(source) : null;
}

/** The design system the surface's session is told about. */
export function loadSurfaceDesignSystem(
  workspaceRoot: string,
  chatSurface: boolean
): ProjectDesignSystem | null {
  return chatSurface ? loadProjectDesignSystem(workspaceRoot) : loadCodeDesignSystem(workspaceRoot);
}
