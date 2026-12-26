import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { isPathInsideOrSame } from "@mokun/core";

import { type LineageSource } from "../tools/artifact/artifact-lineage.js";
import { readEntryLineages } from "../tools/artifact/artifact-lineage-entries.js";
import { readHtmlTitle } from "../chat/chat-artifact-previews.js";
import {
  isDesignSeedablePage,
  promotionUnit,
  resolveChatFileAcrossRoots
} from "../chat/chat-files.js";
import {
  CHAT_ARTIFACTS_DIR,
  chatProjectLibraryRoot,
  chatSessionRoot
} from "../workspace/chat-session-layout.js";
import { planFolderCopy, skillFolderFiles } from "../skills/skill-folder-copy-plan.js";
import { resolveRealPathInsideSkill } from "../skills/skill-package-links.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { PROJECT_DESIGN_SYSTEM_DIR, readDesignPackCatalog } from "../design/design-pack.js";
import { resolveDesignPackDir } from "../utils/design-pack-dir.js";
import { vendorReferences, vendorSourcePaths } from "../design/design-page-vendor.js";
import { copyDesignSystemNextToPage } from "../design/design-system-page-copy.js";
import { linkSystemStylesheet, pageStylesheetOf } from "../design/design-system-page-link.js";
import { NO_STYLESHEET_OUTPUT_TYPES } from "../design/project-design-system.js";
import { isPresentationRef, seedDesignFromPresentation } from "./design-office-seed.js";
import { copyArtifactUnit, safeFolderName, unitFolderName } from "../chat/design-unit-copy.js";

/**
 * "Open in Design": the page of a chat, copied into a design's chat folder so
 * the design's preview shows it at once and its chat can keep editing it. The
 * unit (the page's artifact folder, or the loose page with what it
 * references) travels whole; the chat it came from is not touched.
 */

export interface ChatPageSeed {
  /** The page's `<title>`, when it has one. */
  title?: string;
  /** What the page was copied from (the design's `origin`); absent for a template. */
  source?: LineageSource;
  /** The page in the design's chat, as that chat's tools name it (`artifacts/<folder>/<page>.html`). */
  ref: string;
  /** The medium of the seeded page when it is one (a converted presentation is a deck); absent: the design keeps its own. */
  outputType?: "deck";
}

/** `library/<name>` when the file sits in a library entry a chat kept; null for any other file. */
function keptLibraryEntry(file: { ref: string; area: string; projectRoot: string }): string | null {
  if (file.area !== "library") return null;
  const name = file.ref.split("/")[1];
  if (!name) return null;
  const dir = path.join(chatProjectLibraryRoot(file.projectRoot), name);
  const kept = readEntryLineages(dir).some((entry) => entry.root === "" && entry.lineage.kept);
  return kept ? `library/${name}` : null;
}

/** Copy the page `ref` of chat `sessionId` into chat `designSessionId` of the design at `designRoot`; a PowerPoint file becomes a deck page. Throws when `ref` is neither an HTML page nor a `.pptx` of that chat's artifacts. */
export function seedDesignFromChatPage(input: {
  /** The roots the source chat's project may sit under (a shared session). */
  projectRoots: readonly string[];
  sessionId: string;
  ref: string;
  /** The chat project the source chat belongs to, and the design the copy goes to (for the lineage). */
  sourceProjectId: string;
  designProjectId: string;
  designRoot: string;
  designSessionId: string;
}): ChatPageSeed {
  const file = resolveChatFileAcrossRoots(input.projectRoots, input.sessionId, input.ref);
  const keptEntry = keptLibraryEntry(file);
  const unit = keptEntry ?? promotionUnit(file.ref);
  if (!unit || !isDesignSeedablePage(file.ref, file.area, keptEntry !== null)) {
    throw new Error(
      "Only an HTML page or a PowerPoint file under artifacts/ can be opened in Design"
    );
  }
  if (!existsSync(file.abs)) throw new Error(`${file.ref} does not exist`);
  // A kept file sits in the project's library: the project root is its source root.
  const sessionRoot = keptEntry
    ? path.resolve(file.projectRoot)
    : chatSessionRoot(file.projectRoot, input.sessionId);
  if (isPresentationRef(file.ref)) {
    return seedDesignFromPresentation({
      file: file.abs,
      source: {
        kind: "chat",
        projectId: input.sourceProjectId,
        sessionId: input.sessionId,
        ref: input.ref
      },
      sourceRoot: sessionRoot,
      unit: file.ref,
      designProjectId: input.designProjectId,
      designRoot: input.designRoot,
      designSessionId: input.designSessionId
    });
  }
  const folder = unitFolderName(unit);
  const designChat = chatSessionRoot(input.designRoot, input.designSessionId);
  const title = readHtmlTitle(file.abs);
  const source: LineageSource = {
    kind: "chat",
    projectId: input.sourceProjectId,
    sessionId: input.sessionId,
    ref: input.ref,
    ...(title ? { title } : {})
  };
  copyArtifactUnit(sessionRoot, unit, path.join(designChat, CHAT_ARTIFACTS_DIR, folder), {
    source,
    target: {
      kind: "design",
      projectId: input.designProjectId,
      sessionId: input.designSessionId,
      ref: `${CHAT_ARTIFACTS_DIR}/${folder}`
    }
  });
  const inUnit = unit === file.ref ? path.basename(file.ref) : file.ref.slice(unit.length + 1);
  return {
    ...(title ? { title } : {}),
    source,
    ref: `${CHAT_ARTIFACTS_DIR}/${folder}/${inUnit}`
  };
}

const HTML_PAGE = /\.html?$/i;

/**
 * Copy the HTML page `page` (a `/`-separated path inside `workspaceRoot`, e.g.
 * one a code session wrote under `.mokun/mockups/`) into chat `designSessionId`
 * of the design at `designRoot`, with the local files it references. The page
 * lands in `artifacts/<folder>/` — the page's own folder, or its name when it
 * sits at the top or is not named `index` — and the workspace is not touched.
 * A PowerPoint file (`.pptx`) becomes a deck page the same way. Throws when
 * `page` is not an HTML or PowerPoint file that really lies inside the
 * workspace (a link out of it is no page of it).
 */
export function seedDesignFromWorkspacePage(input: {
  workspaceRoot: string;
  page: string;
  designProjectId: string;
  designRoot: string;
  designSessionId: string;
}): ChatPageSeed {
  const segments = input.page.split("/");
  if (
    !(HTML_PAGE.test(input.page) || isPresentationRef(input.page)) ||
    path.isAbsolute(input.page) ||
    segments.some((segment) => segment === ".." || segment === "")
  ) {
    throw new Error(
      "Only an HTML page or a PowerPoint file inside the workspace can be opened in Design"
    );
  }
  const abs = path.join(input.workspaceRoot, ...segments);
  if (!existsSync(abs) || !statSync(abs).isFile()) throw new Error(`${input.page} does not exist`);
  if (!isPathInsideOrSame(realpathSync(input.workspaceRoot), realpathSync(abs))) {
    throw new Error(`${input.page} lies outside the workspace`);
  }
  if (isPresentationRef(input.page)) {
    return seedDesignFromPresentation({
      file: abs,
      source: { kind: "workspace", path: path.resolve(input.workspaceRoot), ref: input.page },
      sourceRoot: input.workspaceRoot,
      unit: input.page,
      designProjectId: input.designProjectId,
      designRoot: input.designRoot,
      designSessionId: input.designSessionId
    });
  }
  const name = path.basename(input.page).replace(HTML_PAGE, "");
  const parent = segments.length > 1 ? segments[segments.length - 2] : undefined;
  const folder = safeFolderName(name === "index" && parent ? parent : name);
  const dest = path.join(
    chatSessionRoot(input.designRoot, input.designSessionId),
    CHAT_ARTIFACTS_DIR,
    folder
  );
  const title = readHtmlTitle(abs);
  const source: LineageSource = {
    kind: "workspace",
    path: path.resolve(input.workspaceRoot),
    ref: input.page,
    ...(title ? { title } : {})
  };
  copyArtifactUnit(input.workspaceRoot, input.page, dest, {
    source,
    target: {
      kind: "design",
      projectId: input.designProjectId,
      sessionId: input.designSessionId,
      ref: `${CHAT_ARTIFACTS_DIR}/${folder}`
    }
  });
  if (!existsSync(path.join(dest, path.basename(input.page)))) {
    throw new Error(`${input.page} could not be copied`);
  }
  return {
    ...(title ? { title } : {}),
    source,
    ref: `${CHAT_ARTIFACTS_DIR}/${folder}/${path.basename(input.page)}`
  };
}

/** Copy the shared scripts a seeded template page loads as `vendor/<rest>` (`design-page-vendor.ts`). */
function copyVendorFiles(skillRoot: string, page: string): void {
  const pageDir = path.dirname(page);
  for (const rest of vendorReferences(readFileSync(page, "utf8"))) {
    const to = path.join(pageDir, "vendor", ...rest.split("/"));
    if (existsSync(to)) continue;
    for (const candidate of vendorSourcePaths(rest)) {
      try {
        const from = resolveRealPathInsideSkill(skillRoot, candidate);
        if (!statSync(from).isFile()) continue;
        mkdirSync(path.dirname(to), { recursive: true });
        copyFileSync(from, to);
        break;
      } catch (error) {
        noteSuppressedError("design-chat-seed.vendor", error, "probe");
      }
    }
  }
}

/**
 * Link the stylesheet of the design system in `projectRoot` from the seeded
 * `page` and copy it (and what it loads) next to the page, as a page write
 * would. The page keeps working without it, so a failure leaves it as copied.
 */
function linkProjectSystem(page: string, projectRoot: string): void {
  try {
    const sheet = pageStylesheetOf(path.join(projectRoot, PROJECT_DESIGN_SYSTEM_DIR));
    if (!sheet) return;
    const html = readFileSync(page, "utf8");
    const linked = linkSystemStylesheet(html, sheet);
    if (linked !== html) writeFileSync(page, linked);
    copyDesignSystemNextToPage(projectRoot, page, linked);
  } catch (error) {
    noteSuppressedError("design-chat-seed.link-system", error, "best-effort");
  }
}

/**
 * The pack template a design was created with, as the page of its first chat:
 * `artifacts/<id>/<id>.html` with the template's assets beside it and the
 * shared scripts it loads, so the model edits a page that already exists
 * instead of retyping one. `null` when there is no pack, template or example
 * to seed — a design never depends on its pack being complete; nothing is left
 * behind then. With `systemRoot` (the design's project root, its system already
 * final) the page links that system's stylesheet, unless the template's medium
 * cannot link one.
 */
export function seedDesignFromTemplate(input: {
  templateId: string;
  designRoot: string;
  designSessionId: string;
  /** The staged pack; default: the one the runtime resolves. */
  packDir?: string | null;
  systemRoot?: string;
}): ChatPageSeed | null {
  const dir = input.packDir === undefined ? resolveDesignPackDir() : input.packDir;
  const template = readDesignPackCatalog(dir).templates.find((t) => t.id === input.templateId);
  if (!dir || !template?.example) return null;
  const skillRoot = path.join(dir, "skills", template.skill);
  const folder = path.posix.dirname(template.example);
  const unit = path.join(
    chatSessionRoot(input.designRoot, input.designSessionId),
    CHAT_ARTIFACTS_DIR,
    template.id
  );
  const page = path.join(unit, `${template.id}.html`);
  try {
    const files = skillFolderFiles(skillRoot, folder).map((file) => file.slice(folder.length + 1));
    for (const pair of planFolderCopy(files, folder, page, false)) {
      mkdirSync(path.dirname(pair.to), { recursive: true });
      copyFileSync(resolveRealPathInsideSkill(skillRoot, `${folder}/${pair.from}`), pair.to);
    }
    if (!existsSync(page) || !statSync(page).isFile()) {
      throw new Error(`${folder} holds no entry page`);
    }
    copyVendorFiles(skillRoot, page);
  } catch (error) {
    noteSuppressedError("design-chat-seed.template", error, "best-effort");
    rmSync(unit, { recursive: true, force: true });
    return null;
  }
  if (input.systemRoot && !NO_STYLESHEET_OUTPUT_TYPES.has(template.outputType)) {
    linkProjectSystem(page, input.systemRoot);
  }
  const title = readHtmlTitle(page);
  return {
    ...(title ? { title } : {}),
    ref: `${CHAT_ARTIFACTS_DIR}/${template.id}/${template.id}.html`
  };
}
