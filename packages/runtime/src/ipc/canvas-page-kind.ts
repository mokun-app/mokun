/**
 * What kind of page the Canvas shows, decided once for every client from the
 * same resolvers that gate the page's tools: a chat's `artifacts/` page, a
 * project `library/` page (a Design page), a mockup of a code session's
 * workspace, any other HTML page the preview route serves, or a PowerPoint
 * file (`office.file`, which Open in Design turns into a deck). The clients
 * read the kind's tools from `pageKinds` in `contracts/ui-actions.json`; none
 * re-derives it from a path.
 */

import { existsSync, statSync } from "node:fs";
import path from "node:path";

import { resolveChatFileAcrossRoots } from "../chat/chat-files.js";
import { designFailure } from "../design/design-error.js";
import { isPresentationRef } from "../projects/design-office-seed.js";
import { isRecord } from "../utils/unknown-record.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { artifactFileScopeFor, artifactFsPath } from "./artifact-files.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";
import { isHtmlRef, resolveReviewPage } from "./processors/design-page-access.js";
import type { IpcActionResult } from "./protocol.js";

export type CanvasPageKind =
  "chat.page" | "design.page" | "code.mockup" | "repo.page" | "office.file";

/** An absolute file a ref names (`@fs/<path>` or the path itself); null for a chat ref. */
function absoluteOf(ref: string): string | null {
  if (ref.startsWith("@fs/")) return artifactFsPath(ref);
  return path.isAbsolute(ref) ? ref : null;
}

/** A page of the session: its kind and the file the ref names. */
export interface CanvasPage {
  kind: CanvasPageKind;
  abs: string;
}

/** A file of the session the preview route serves by its absolute path, or null. */
function grantedFile(
  deps: Pick<
    IpcServerDeps,
    "getPreviewRoots" | "resolveChatProjectRoots" | "sessionDeps" | "store"
  >,
  sessionId: string,
  ref: string
): string | null {
  const abs = absoluteOf(ref);
  const granted = abs ? artifactFileScopeFor(deps, sessionId).resolveGrantedFile?.(abs) : null;
  return granted && existsSync(granted) ? granted : null;
}

/** The PowerPoint file `ref` names: a file of the chat, else one of the code workspace the preview route grants. */
function presentationPage(
  deps: Pick<
    IpcServerDeps,
    "getPreviewRoots" | "resolveChatProjectRoots" | "sessionDeps" | "store"
  >,
  sessionId: string,
  ref: string
): CanvasPage | null {
  const roots = deps.resolveChatProjectRoots?.(sessionId) ?? [];
  if (roots.length > 0) {
    try {
      const file = resolveChatFileAcrossRoots(roots, sessionId, ref);
      if (existsSync(file.abs)) return { kind: "office.file", abs: file.abs };
    } catch (error) {
      noteSuppressedError("canvas-page-kind.presentation", error, "probe");
    }
  }
  const abs = grantedFile(deps, sessionId, ref);
  return abs ? { kind: "office.file", abs } : null;
}

/** A ref the Canvas can name a kind of: an HTML page or a PowerPoint file. */
const isCanvasRef = (ref: unknown): ref is string =>
  isHtmlRef(ref) || (typeof ref === "string" && isPresentationRef(ref));

/** The page the `ref` names in the session; null when it is no page this session can show. */
export function canvasPage(
  deps: IpcServerDeps,
  sessionId: string,
  ref: unknown
): CanvasPage | null {
  if (typeof ref === "string" && isPresentationRef(ref)) {
    return presentationPage(deps, sessionId, ref);
  }
  if (!isHtmlRef(ref)) return null;
  try {
    const page = resolveReviewPage(deps, sessionId, ref);
    if (!existsSync(page.abs)) return null;
    const kind =
      page.area === "workspace"
        ? "code.mockup"
        : page.area === "library"
          ? "design.page"
          : "chat.page";
    return { kind, abs: page.abs };
  } catch (error) {
    noteSuppressedError("canvas-page-kind.resolve", error, "probe");
    // Neither a chat page nor a mockup: a file the preview route grants is still a page of the repo.
    const granted = grantedFile(deps, sessionId, ref);
    return granted ? { kind: "repo.page", abs: granted } : null;
  }
}

/** The page's write time, the baseline an edit of it names (`editDesignPage` `expectedModifiedAtMs`). */
function modifiedAtOf(abs: string): number | null {
  try {
    return statSync(abs).mtimeMs;
  } catch (error) {
    noteSuppressedError("canvas-page-kind.stat", error, "probe");
    return null;
  }
}

/** `canvasPageKind` — the kind and write time of the page `params.ref` names in the envelope's session. */
export function canvasPageKindAnswer(deps: IpcServerDeps, params: unknown): IpcActionResult {
  const ref = isRecord(params) ? params.ref : undefined;
  if (!isCanvasRef(ref)) return { handled: true, result: designFailure("invalid_params") };
  const page = canvasPage(deps, deps.store.getState().sessionId, ref);
  const modifiedAtMs = page ? modifiedAtOf(page.abs) : null;
  return {
    handled: true,
    result:
      page && modifiedAtMs !== null
        ? { success: true, kind: page.kind, modifiedAtMs }
        : designFailure("page_not_found")
  };
}
