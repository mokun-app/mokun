/**
 * Where a file link in an assistant answer opens. The runtime writes file
 * references as absolute `file://` URLs (`#L` anchors for lines); the client
 * only routes them:
 *
 * - code surface, file under the workspace root → the workspace editor at
 *   that line (workspace-relative path, never one that climbs out with `..`);
 *   a design mockup page (`.mokun/mockups/…html`) → the Canvas, by its
 *   absolute path like the explorer's "Open in Canvas";
 * - chat surface, HTML file inside the chat's files (`artifacts/…`,
 *   `library/…`) → the Canvas, like the inspector's Open in Canvas;
 * - anything else → the native managed-path opener, which re-validates the
 *   path in Rust (the URL is data, not authority).
 *
 * Citation chips (`#page=` / `#ref=` sources) never reach this function — the
 * markdown renderer keeps them on the citation path. Pure.
 */

import { canOpenInCanvas } from "../../domain/canvas-renderer.js";
import {
  chatFileRef,
  isChatFileRef,
  relativeUnder,
  type ChatFileRoots
} from "../../application/artifact-catalog.js";
import { isCodeMockupPage } from "../../domain/design-draft.js";
import type { EditorLineReveal } from "../editor/editor-file-io.js";
import { fileLinkTarget } from "../../ui/markdown/safe-link-policy.js";

export type FileLinkRoute =
  | { kind: "editor"; relativePath: string; reveal?: EditorLineReveal }
  /** A chat file ref, or the absolute path of a code workspace's mockup page. */
  | { kind: "canvas"; ref: string }
  | { kind: "managedPath"; path: string };

export interface FileLinkRouteContext {
  surface: "chat" | "code";
  /** Root the workspace editor opens relative paths against (empty/null: none). */
  workspaceRoot: string | null;
  /** The focused chat's session + library roots (`listChatFiles`); null until listed. */
  chatFileRoots: ChatFileRoots | null;
}

/** Relative path below `root` with only real name segments (no `.` / `..` / empty). */
function editorRelativePath(root: string | null, path: string): string | null {
  if (!root) return null;
  const relative = relativeUnder(root, path);
  if (relative === null) return null;
  const segments = relative.split("/");
  return segments.every((segment) => segment.length > 0 && segment !== "." && segment !== "..")
    ? relative
    : null;
}

export function routeFileLink(href: unknown, context: FileLinkRouteContext): FileLinkRoute | null {
  const target = fileLinkTarget(href);
  if (target === null) return null;
  if (context.surface === "code") {
    const relativePath = editorRelativePath(context.workspaceRoot, target.path);
    if (relativePath !== null) {
      if (isCodeMockupPage(relativePath)) return { kind: "canvas", ref: target.path };
      return target.line === undefined
        ? { kind: "editor", relativePath }
        : {
            kind: "editor",
            relativePath,
            reveal: {
              line: target.line,
              ...(target.endLine !== undefined ? { endLine: target.endLine } : {})
            }
          };
    }
  } else if (canOpenInCanvas(target.path) && context.chatFileRoots !== null) {
    // Whatever the Canvas renders opens there (`contracts/canvas-renderers.json`).
    const ref = chatFileRef(target.path, context.chatFileRoots);
    if (isChatFileRef(ref)) return { kind: "canvas", ref };
  }
  return { kind: "managedPath", path: target.path };
}
