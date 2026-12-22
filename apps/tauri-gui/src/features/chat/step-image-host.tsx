/**
 * Image seam for the turn rail. A tool step that read or made an image
 * (`workspace_read` on a PNG, an image tool) shows the picture when expanded;
 * its bytes come from the same native scoped-resource bridge the Canvas and the
 * inspector preview use (`ArtifactPreviewLoader`) — the runtime token never
 * reaches the webview, and the runtime's preview gate decides what the chat
 * may read. Without the bridge (browser dev, tests) the step keeps its text.
 */

import { createContext, useContext, useMemo, type JSX, type ReactNode } from "react";
import { isAbsoluteLocalPath, isChatFileRef } from "../../application/artifact-catalog.js";
import { basename } from "../../domain/workspace-path.js";
import { managedPathFromFileUrl } from "../../ui/markdown/safe-link-policy.js";
import { filePresentation } from "../editor/editor-file-kind.js";
import type { ArtifactPreviewLoader } from "../inspector/ArtifactPreview.js";
import { trimTrailing } from "../../domain/char-trim.js";

export interface StepImageHost {
  sessionId: string;
  /** Root a relative tool path resolves against; null when the chat has no folder. */
  workspaceRoot: string | null;
  loader: ArtifactPreviewLoader;
}

const StepImageHostContext = createContext<StepImageHost | null>(null);

export function useStepImageHost(): StepImageHost | null {
  return useContext(StepImageHostContext);
}

export function StepImageHostProvider({
  loader,
  sessionId,
  workspaceRoot,
  children
}: {
  loader: ArtifactPreviewLoader | null;
  sessionId: string | null;
  workspaceRoot: string | null;
  children: ReactNode;
}): JSX.Element {
  const host = useMemo<StepImageHost | null>(
    () => (loader && sessionId ? { loader, sessionId, workspaceRoot } : null),
    [loader, sessionId, workspaceRoot]
  );
  return <StepImageHostContext.Provider value={host}>{children}</StepImageHostContext.Provider>;
}

/**
 * The ref the preview bridge reads for a step's `targetPath`, or null when the
 * path is no browser-renderable image or cannot be placed: an absolute path
 * and a chat ref (`artifacts/…`) travel as they are, a relative path resolves
 * against the working folder.
 */
export function stepImageRef(
  targetPath: string | undefined,
  workspaceRoot: string | null
): string | null {
  const path = targetPath?.trim() ?? "";
  if (path.length === 0 || filePresentation(path) !== "image") return null;
  if (isAbsoluteLocalPath(path) || isChatFileRef(path)) return path;
  const segments = path.replace(/\\/g, "/").split("/");
  if (!workspaceRoot || segments.some((segment) => segment === ".." || segment === "")) return null;
  return `${trimTrailing(workspaceRoot, "\\/")}/${segments.filter((s) => s !== ".").join("/")}`;
}

/**
 * The preview ref of a local answer image (`file:///…` URL or absolute path),
 * or null for anything else — remote URLs stay with the markdown policy.
 */
export function answerImageRef(src: string): string | null {
  const trimmed = src.trim();
  const path = /^file:/i.test(trimmed) ? managedPathFromFileUrl(trimmed) : trimmed;
  if (path === null || !isAbsoluteLocalPath(path) || filePresentation(path) !== "image") {
    return null;
  }
  return path;
}

export function stepImageName(ref: string): string {
  return basename(ref.replace(/\\/g, "/"));
}
