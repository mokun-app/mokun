// ── Design draft target ─────────────────────────────────────────────────────
// Which file a streamed write call drafts, and what that file holds already.
import path from "node:path";
import { isCodeMockupSegments } from "../utils/code-mockups.js";
import { normalizeArtifactRequestedPath } from "../tools/artifact/artifact-path-utils.js";
import fs from "node:fs";
import { type DesignPageDraftOptions } from "./design-page-draft.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export type DraftMode = "replace" | "append" | "edit";

/**
 * The file-write calls whose arguments carry a whole page, its next chunk, or
 * narrow edits of the page on disk.
 */
export const DRAFT_TOOL_MODES: Readonly<Record<string, DraftMode>> = {
  workspace_create: "replace",
  create_artifact: "replace",
  update_artifact: "replace",
  workspace_append: "append",
  workspace_replace: "edit",
  patch_artifact: "edit"
};

/** The surface a draft follows: the chat's deliverable area, or the code surface's mockups. */
export type DesignDraftSurface = "chat" | "code";

/** Artifact tools save into `artifacts/` under a name of their own. */
function isArtifactTool(toolName: string): boolean {
  return (
    toolName === "create_artifact" ||
    toolName === "update_artifact" ||
    toolName === "patch_artifact"
  );
}

/**
 * The workspace-relative ref a write's `path` argument names, or null when the
 * write is no HTML page of the surface's drafting area: `artifacts/` on the
 * chat surface, `.mokun/mockups/` on the code surface. Artifact tools name
 * their entry the way the save does (`index.html` is named after its folder).
 */
export function draftTargetRef(
  chatRoot: string,
  toolName: string,
  rawPath: string,
  surface: DesignDraftSurface = "chat"
): string | null {
  const slashed = rawPath.trim().replace(/\\/g, "/");
  if (!slashed) return null;
  let relative = slashed;
  if (path.isAbsolute(rawPath.trim())) {
    const inside = path.relative(chatRoot, rawPath.trim()).replace(/\\/g, "/");
    if (!inside || inside.startsWith("..") || path.isAbsolute(inside)) return null;
    relative = inside;
  }
  if (surface === "code") {
    if (!Object.hasOwn(DRAFT_TOOL_MODES, toolName) || isArtifactTool(toolName)) return null;
    const codeRef = path.posix.normalize(relative);
    return isCodeMockupSegments(codeRef.split("/")) && /\.html?$/i.test(codeRef) ? codeRef : null;
  }
  const named = isArtifactTool(toolName)
    ? normalizeArtifactRequestedPath(relative, "<!doctype html>", {
        exists: (logical) => fs.existsSync(path.join(chatRoot, logical))
      })
    : relative;
  const ref = path.posix.normalize(named);
  if (ref.split("/").some((segment) => segment === "..")) return null;
  if (!ref.startsWith("artifacts/") || !/\.html?$/i.test(ref)) return null;
  return ref;
}

export function readFileBase(abs: string, within?: string): string | null {
  try {
    const stat = fs.lstatSync(abs);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > DESIGN_DRAFT_MAX_CHARS) return null;
    if (within !== undefined) {
      const inside = path.relative(fs.realpathSync(within), fs.realpathSync(abs));
      if (!inside || inside.startsWith("..") || path.isAbsolute(inside)) return null;
    }
    return fs.readFileSync(abs, "utf8");
  } catch (error) {
    noteSuppressedError("design-page-draft.readFileBase", error, "probe");
    return null;
  }
}

/** `target` with its nearest existing ancestor resolved: a page not written yet still has an identity. */
export function realWithMissingTail(target: string): string {
  const missing: string[] = [];
  let probe = path.resolve(target);
  for (;;) {
    try {
      return path.join(fs.realpathSync(probe), ...missing.reverse());
    } catch (error) {
      noteSuppressedError("design-page-draft.realWithMissingTail", error, "probe");
      const parent = path.dirname(probe);
      if (parent === probe) return path.resolve(target);
      missing.push(path.basename(probe));
      probe = parent;
    }
  }
}

export function rootOf(options: Pick<DesignPageDraftOptions, "chatRoot">): string {
  return typeof options.chatRoot === "function" ? options.chatRoot() : options.chatRoot;
}

/**
 * Past this size the draft stops following the stream and keeps its last state.
 * @provenance cap
 */
export const DESIGN_DRAFT_MAX_CHARS = 1_500_000;
