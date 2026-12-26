/** Which page a ref of a Design or Canvas method names, and how the user's change to it is written. */

import { statSync } from "node:fs";
import path from "node:path";

import type { UserChangeKind } from "../../checkpoints/checkpoint-types.js";
import {
  CHAT_LIBRARY_DIR,
  chatProjectLibraryRoot,
  chatSessionRoot
} from "../../workspace/chat-session-layout.js";
import { resolveChatFileAcrossRoots } from "../../chat/chat-files.js";
import type { DesignMomentSink } from "../../design/design-moments.js";
import { writeWorkspaceFileForUser } from "../../tools/workspace/workspace-user-write.js";
import { resolveCodeMockupPage, type CodeMockupPage } from "../design-code-page.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export type DesignPage = ReturnType<typeof resolveChatFileAcrossRoots>;

/** A page the Canvas review reaches: a chat's page, or a code session's mockup. */
export type ReviewPage = DesignPage | CodeMockupPage;

/** Filesystem mtimes round-trip through JSON exactly; this absorbs only float formatting. */
const MTIME_EPSILON_MS = 1;

export const isHtmlRef = (ref: unknown): ref is string =>
  typeof ref === "string" && /\.html?$/i.test(ref);

/** Where a design method records the moments it times: this chat's trace. */
export const designMomentSink =
  (deps: Pick<IpcServerDeps, "agentController">): DesignMomentSink =>
  (input) =>
    deps.agentController.recordDesignMoment(input);

/** The page a ref names in the chat of the envelope session (the preview's own resolver). */
export function resolveDesignPage(
  deps: Pick<IpcServerDeps, "resolveChatProjectRoots">,
  sessionId: string,
  ref: string
): DesignPage {
  return resolveChatFileAcrossRoots(
    deps.resolveChatProjectRoots?.(sessionId) ?? [],
    sessionId,
    ref
  );
}

/**
 * The page the Canvas review (pins, versions, frames, element picks) reaches
 * in the envelope session: a chat's page by its ref, in a code session (no chat
 * project roots) a mockup of its workspace by its route path
 * (`design-code-page.ts`). Edit, undo, quick edit and the version list share it;
 * only the library import keeps the chat-only `resolveDesignPage`.
 */
export function resolveReviewPage(deps: IpcServerDeps, sessionId: string, ref: string): ReviewPage {
  const chatRoots = deps.resolveChatProjectRoots?.(sessionId) ?? [];
  return chatRoots.length > 0
    ? resolveChatFileAcrossRoots(chatRoots, sessionId, ref)
    : resolveCodeMockupPage(deps, sessionId, ref);
}

/** The page changed on disk after the client's `expectedModifiedAtMs` baseline. */
export function modifiedSince(abs: string, expected: number): number | null {
  try {
    const current = statSync(abs).mtimeMs;
    return current > expected + MTIME_EPSILON_MS ? current : null;
  } catch (error) {
    noteSuppressedError("design-page-access.modifiedSince", error, "probe");
    return null;
  }
}

export interface UserChange {
  label: string;
  /** Consecutive changes with one key share a checkpoint run. */
  coalesceKey?: string;
  /** What the change is, read back by the page's undo / redo (`design-page-history.ts`). */
  change: UserChangeKind;
}

/** Where a page is written: the root its write is sandboxed to, its path from there, and whether that root is outside the chat's own checkpoint root. */
function writeTarget(
  page: ReviewPage,
  sessionId: string
): { workspaceRoot: string; relativePath: string; outsideSession: boolean } {
  if (page.area === "workspace") {
    return { workspaceRoot: page.projectRoot, relativePath: page.ref, outsideSession: true };
  }
  if (page.area === "library") {
    return {
      workspaceRoot: chatProjectLibraryRoot(page.projectRoot),
      relativePath: page.ref.slice(CHAT_LIBRARY_DIR.length + 1),
      outsideSession: true
    };
  }
  return {
    workspaceRoot: chatSessionRoot(page.projectRoot, sessionId),
    relativePath: page.ref,
    outsideSession: false
  };
}

/**
 * Write a page as the user. A `library/` page is written in the project
 * library, a chat page in the chat's folder, a code mockup in its workspace —
 * never a copy under another.
 */
export async function writeDesignPage(
  deps: Pick<IpcServerDeps, "checkpointManager" | "store">,
  sessionId: string,
  page: ReviewPage,
  content: string,
  change: UserChange,
  derivedFrom?: string
): Promise<Awaited<ReturnType<typeof writeWorkspaceFileForUser>>> {
  const target = writeTarget(page, sessionId);
  return writeUnder(deps, target, content, change, derivedFrom);
}

/**
 * A file beside the page (`images/…`, a path from the page's folder), written
 * in the page's own write root, so the sandbox and the checkpoint apply as to
 * the page; with the page's `change` (one `coalesceKey`) both land in one run.
 */
export async function writeDesignPageSibling(
  deps: Pick<IpcServerDeps, "checkpointManager" | "store">,
  sessionId: string,
  page: ReviewPage,
  sibling: string,
  bytes: Uint8Array,
  change: UserChange
): Promise<Awaited<ReturnType<typeof writeWorkspaceFileForUser>>> {
  const target = writeTarget(page, sessionId);
  const relativePath = path.posix.join(path.posix.dirname(target.relativePath), sibling);
  return writeUnder(deps, { ...target, relativePath }, bytes, change);
}

async function writeUnder(
  deps: Pick<IpcServerDeps, "checkpointManager" | "store">,
  target: ReturnType<typeof writeTarget>,
  content: string | Uint8Array,
  change: UserChange,
  derivedFrom?: string
): Promise<Awaited<ReturnType<typeof writeWorkspaceFileForUser>>> {
  const { workspaceRoot, relativePath, outsideSession } = target;
  const manager = deps.checkpointManager;
  return writeWorkspaceFileForUser({
    workspaceRoot,
    relativePath,
    content,
    ...(derivedFrom !== undefined ? { expectedContent: derivedFrom } : {}),
    ...(manager
      ? {
          userChange: manager.userChange(
            {
              ...change,
              ...(typeof content === "string" ? { writes: content } : {}),
              duringRun: deps.store.getState().generating
            },
            outsideSession ? { writeRoots: [workspaceRoot] } : {}
          )
        }
      : {})
  });
}
