/**
 * The code surface's design pages for the Canvas review (comments / pins,
 * versions, element picks, edits and undo / redo): a session without chat project roots addresses a
 * page as `@fs/<absolute path>`, the way the preview route does, and the
 * review reaches only the mockups of its workspace — `<workspace>/.mokun/mockups/**`,
 * the declaration that a page is a design (`design/code-mockups.ts`). The
 * reach is the preview route's own (`artifactFileScopeFor`: the session's
 * roots, no dot segment outside the mockups subtree, no link out of it), so a
 * page is reviewable exactly when it is previewable and sits in a workspace
 * of this session.
 */

import { existsSync } from "node:fs";
import path from "node:path";

import { CODE_MOCKUPS_SEGMENTS, isCodeMockupSegments } from "../design/code-mockups.js";
import { artifactFileScopeFor, artifactFsPath } from "./artifact-files.js";
import { relativeWithin } from "./document-preview.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";

/** A mockup page of a code session; `ref` is its path from the workspace root, `/`-separated. */
export interface CodeMockupPage {
  ref: string;
  abs: string;
  area: "workspace";
  /** The workspace root the page lies in (the root its write is sandboxed to). */
  projectRoot: string;
}

/**
 * The folders a code session's tools and project live in: its tools' folder (a
 * worktree when one is bound), then the project root. The envelope's own
 * session or a live background one; none for a session that is not live.
 */
export function sessionWorkspaceRoots(deps: IpcServerDeps, sessionId: string): string[] {
  const scoped =
    deps.store.getState().sessionId === sessionId ? deps : deps.sessionDeps?.(sessionId);
  const roots = [scoped?.agentController?.workspaceRoot, scoped?.workspaceRoot];
  return [...new Set(roots.filter((root): root is string => Boolean(root)))];
}

/** A file's path relative to the code session's workspace, `/`-separated; null outside every workspace root. */
export function workspaceRefOf(deps: IpcServerDeps, sessionId: string, abs: string): string | null {
  for (const root of sessionWorkspaceRoots(deps, sessionId)) {
    const rel = relativeWithin(root, abs);
    if (rel) return rel.split(path.sep).join("/");
  }
  return null;
}

/** The file a ref names: `@fs/<absolute path>`, an absolute path, or a mockup's workspace-relative path. */
function candidateOf(ref: string, roots: readonly string[]): string {
  if (ref.startsWith("@fs/")) {
    const abs = artifactFsPath(ref);
    if (abs === null) throw new Error("Not an absolute path");
    return abs;
  }
  if (path.isAbsolute(ref)) return ref;
  const inRoot = roots.map((root) => path.join(root, ref));
  const found = inRoot.find((candidate) => existsSync(candidate));
  if (found === undefined) throw new Error("Not a mockup of this workspace");
  return found;
}

/** The mockup page a ref names in the code session `sessionId`; throws when it is none. */
export function resolveCodeMockupPage(
  deps: IpcServerDeps,
  sessionId: string,
  ref: string
): CodeMockupPage {
  const roots = sessionWorkspaceRoots(deps, sessionId);
  const abs = artifactFileScopeFor(deps, sessionId).resolveGrantedFile?.(
    candidateOf(ref.trim(), roots)
  );
  if (!abs) throw new Error("Not a page of this session's folders");
  for (const root of roots) {
    const rel = relativeWithin(root, abs);
    const segments = rel?.split(path.sep) ?? [];
    if (rel && isCodeMockupSegments(segments)) {
      return { ref: segments.join("/"), abs, area: "workspace", projectRoot: root };
    }
  }
  throw new Error(`Not a page below ${CODE_MOCKUPS_SEGMENTS.join("/")}/ of this workspace`);
}
