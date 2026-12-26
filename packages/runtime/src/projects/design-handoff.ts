import {
  cpSync,
  existsSync,
  lstatSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync
} from "node:fs";
import path from "node:path";
import { isPathInsideOrSame } from "@mokun/core";

import { listProjectArtifactPreviews } from "../chat/chat-artifact-previews.js";
import { chatSessionRoot } from "../workspace/chat-session-layout.js";
import { mokunConfigDir } from "../utils/config-dir.js";
import { openHarnessOwnedDirSync } from "../utils/harness-fs.js";
import type { DesignErrorCode } from "../design/design-error.js";
import {
  BUILD_FROM_MOCKUP_BRIEF,
  HANDOFF_DELTA_BRIEF,
  HANDOFF_DELTA_HEADING,
  handoffDeltaPrompt,
  handoffPrompt
} from "../design/design-handoff-brief.js";
import {
  deltaAreaLines,
  deltaIsEmpty,
  diffHandoffFiles,
  handoffFiles,
  isPageFile,
  type HandoffDelta,
  type HandoffFiles
} from "../design/design-handoff-delta.js";
import {
  HANDOFF_DIR,
  PROJECT_DESIGN_SYSTEM_DIR,
  PROJECT_DESIGN_SYSTEM_FILE
} from "../design/design-pack.js";
import { copyArtifactUnit, safeFolderName, unitFolderName } from "../chat/design-unit-copy.js";
import { writeFileAtomic } from "../utils/atomic-write.js";

/**
 * "Continue in Code" (Design tab; Claude Design's hand-off to a coding
 * agent): everything a coding agent needs to build the design, gathered into
 * the code folder the user picked — `<target>/.mokun/design-handoff/<project>/`
 * with the design system (`DESIGN.md` + `design-system/`), every design's
 * newest artifact folder, and `HANDOFF.md` naming them — plus the prompt that
 * waits in the Code tab's composer. `.mokun/` is Mokun's: the coding agent
 * reads it inside its own workspace (no outside-read prompt) and copies what
 * it needs into the project. Each hand-off of a project replaces its previous
 * one and, when there was one, says in HANDOFF.md what changed since
 * (`design-handoff-delta.ts`) and asks for only that to be applied.
 */

export interface DesignHandoff {
  /** Absolute path of the hand-off folder. */
  dir: string;
  /** The code folder it was written into. */
  target: string;
  /** The prompt for the Code tab; names the folder relative to `target`. */
  prompt: string;
  /** Designs (artifact folders) it carries. */
  designs: number;
  /**
   * Present when it replaced an earlier hand-off of the same design in this folder:
   * how many files were added, changed and removed since then (named in HANDOFF.md).
   */
  sinceLast?: { added: number; changed: number; removed: number };
}

/** The hand-off a repeated one replaces: its files and when it was written. */
interface PreviousHandoff {
  files: HandoffFiles;
  at: string;
}

type HandoffTargetProblem = Extract<
  DesignErrorCode,
  "choose_code_folder" | "code_folder_missing" | "code_folder_not_a_folder" | "code_folder_reserved"
>;

function isInside(folder: string, root: string): boolean {
  return isPathInsideOrSame(root, folder);
}

const isSymlink = (file: string): boolean =>
  lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;

/**
 * Why `target` cannot take a hand-off (an error code), or null when it can: an
 * existing absolute folder that is not Mokun's own data (config dir, Chat
 * Projects, Chat Workspace all live in it) and whose `.mokun/` is not a link —
 * a link would send the write wherever it points.
 */
export function handoffTargetProblem(
  target: string | undefined,
  configDir: string = mokunConfigDir()
): HandoffTargetProblem | null {
  if (!target?.trim() || !path.isAbsolute(target)) return "choose_code_folder";
  if (!existsSync(target)) return "code_folder_missing";
  if (!statSync(target).isDirectory()) return "code_folder_not_a_folder";
  const real = realpathSync(target);
  const own = existsSync(configDir) ? realpathSync(configDir) : path.resolve(configDir);
  if (isInside(real, own)) return "code_folder_reserved";
  const mokun = path.join(target, path.dirname(HANDOFF_DIR));
  if (isSymlink(mokun) || isSymlink(path.join(target, HANDOFF_DIR))) return "code_folder_reserved";
  return null;
}

/** Names the project a hand-off folder belongs to, so a same-named project never overwrites it. */
const OWNER_FILE = ".project";

/** `<HANDOFF_DIR>/<name>`, or `<name>-<id>` when another project already owns that folder. */
function handoffFolder(target: string, projectName: string, projectId: string): string {
  const plain = path.join(HANDOFF_DIR, safeFolderName(projectName));
  const ownerFile = path.join(target, plain, OWNER_FILE);
  const owner = existsSync(ownerFile) ? readFileSync(ownerFile, "utf8").trim() : "";
  if (owner && owner !== projectId) return `${plain}-${safeFolderName(projectId)}`;
  return plain;
}

/** Each design's newest artifact folder into `pages/`, one folder per design name. */
function copyHandoffDesigns(
  units: ReturnType<typeof listProjectArtifactPreviews>["units"],
  handoff: {
    projectRoot: string;
    projectName: string;
    projectId: string;
    target: string;
    relative: string;
    dir: string;
  }
): Array<{ folder: string; pages: string[] }> {
  const { projectRoot, projectName, projectId, target, relative, dir } = handoff;
  const copied: Array<{ folder: string; pages: string[] }> = [];
  const taken = new Set<string>();
  for (const unit of units) {
    const folder = unitFolderName(unit.unit);
    if (taken.has(folder)) continue;
    taken.add(folder);
    copyArtifactUnit(
      chatSessionRoot(projectRoot, unit.sessionId),
      unit.unit,
      path.join(dir, "pages", folder),
      {
        source: {
          kind: "design",
          projectId,
          sessionId: unit.sessionId,
          ref: unit.unit,
          title: projectName
        },
        target: {
          kind: "code",
          path: target,
          ref: `${relative.split(path.sep).join("/")}/pages/${folder}`
        }
      }
    );
    copied.push({ folder, pages: unit.pages.map((page) => path.basename(page.ref)) });
  }
  return copied;
}

export function writeDesignHandoff(input: {
  projectRoot: string;
  projectName: string;
  /** The code folder (absolute, existing — `handoffTargetProblem`). */
  target: string;
}): DesignHandoff | null {
  const { projectRoot, projectName, target } = input;
  // Newest folder of each design first; a folder name met again in an older chat is skipped.
  const units = listProjectArtifactPreviews(projectRoot).units;
  if (units.length === 0) return null;
  const projectId = path.basename(path.resolve(projectRoot));
  const relative = handoffFolder(target, projectName, projectId);
  const dir = path.join(target, relative);
  openHarnessOwnedDirSync(target, path.dirname(relative));
  const previous = previousHandoff(dir);
  rmSync(dir, { recursive: true, force: true });
  openHarnessOwnedDirSync(target, path.join(relative, "pages"));
  writeFileAtomic(path.join(dir, OWNER_FILE), projectId);

  const copied = copyHandoffDesigns(units, {
    projectRoot,
    projectName,
    projectId,
    target,
    relative,
    dir
  });
  const designFile = path.join(projectRoot, PROJECT_DESIGN_SYSTEM_FILE);
  const systemDir = path.join(projectRoot, PROJECT_DESIGN_SYSTEM_DIR);
  if (existsSync(designFile)) cpSync(designFile, path.join(dir, PROJECT_DESIGN_SYSTEM_FILE));
  if (existsSync(systemDir)) {
    cpSync(systemDir, path.join(dir, PROJECT_DESIGN_SYSTEM_DIR), {
      recursive: true,
      verbatimSymlinks: true
    });
  }

  const hasSystem = existsSync(designFile);
  const next = handoffFiles(dir);
  const delta = previous ? diffHandoffFiles(previous.files, next) : null;
  writeFileAtomic(
    path.join(dir, "HANDOFF.md"),
    handoffDocument({
      projectName,
      hasSystem,
      hasSystemDir: existsSync(systemDir),
      pages: copied,
      update: previous && delta ? { previous, next, delta } : null
    })
  );
  const shown = `${relative.split(path.sep).join("/")}/`;
  return {
    dir,
    target,
    designs: copied.length,
    prompt: delta ? handoffDeltaPrompt(shown, hasSystem) : handoffPrompt(shown, hasSystem),
    ...(delta
      ? {
          sinceLast: {
            added: delta.added.length,
            changed: delta.changed.length,
            removed: delta.removed.length
          }
        }
      : {})
  };
}

/** The previous hand-off of this folder, read before it is replaced; null for a first one. */
function previousHandoff(dir: string): PreviousHandoff | null {
  const doc = path.join(dir, "HANDOFF.md");
  if (!existsSync(doc)) return null;
  return { files: handoffFiles(dir), at: statSync(doc).mtime.toISOString() };
}

/** `HANDOFF.md`: what the folder holds, what changed since the last hand-off (a repeat), how to build it. */
function handoffDocument(input: {
  projectName: string;
  hasSystem: boolean;
  hasSystemDir: boolean;
  pages: ReadonlyArray<{ folder: string; pages: string[] }>;
  update: { previous: PreviousHandoff; next: HandoffFiles; delta: HandoffDelta } | null;
}): string {
  const { update } = input;
  return [
    `# Hand-off: ${input.projectName}`,
    "",
    "Designs made in Mokun's Design tab, to be built in a codebase.",
    "",
    input.hasSystem
      ? "- `DESIGN.md` — the design system: colors, type, spacing, components. Use its tokens instead of literal values."
      : "- No design system was chosen: take colors, type and spacing from the pages themselves.",
    ...(input.hasSystemDir ? ["- `design-system/` — its token files, fonts and assets."] : []),
    "- `pages/` — one folder per design (HTML mockups; several pages in a folder are variants):",
    ...input.pages.map(
      (entry) =>
        `  - \`pages/${entry.folder}/\` — ${entry.pages.map((page) => `\`${page}\``).join(", ")}`
    ),
    "",
    ...(update ? [...deltaSection(update), ""] : []),
    ...BUILD_FROM_MOCKUP_BRIEF,
    "This folder belongs to Mokun and is replaced by the next hand-off: copy the fonts, logos and",
    "assets you use into the project instead of linking here.",
    ""
  ].join("\n");
}

/** The section a repeated hand-off adds: its previous time, then the changed paths by area. */
function deltaSection(update: {
  previous: PreviousHandoff;
  next: HandoffFiles;
  delta: HandoffDelta;
}): string[] {
  const { previous, next, delta } = update;
  const sides = { previous: previous.files, next };
  const areas = [
    ...deltaAreaLines("Pages", isPageFile, delta, sides),
    ...deltaAreaLines("Design system", (file) => !isPageFile(file), delta, sides)
  ];
  return [
    `## ${HANDOFF_DELTA_HEADING}`,
    "",
    `Previous hand-off: ${previous.at}`,
    "",
    ...(deltaIsEmpty(delta) ? ["No file changed."] : areas),
    "",
    ...HANDOFF_DELTA_BRIEF
  ];
}
