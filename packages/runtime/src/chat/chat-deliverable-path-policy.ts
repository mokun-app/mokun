/**
 * Chat-mode deliverable path airlock — durable creates must land under
 * `artifacts/` of the chat session root.
 *
 * Class of waste: models invent workspace-root folders (`mokun-chat/`,
 * `marketing-saas/design-demos/`, …) instead of `artifacts/<name>/`. Prompt
 * reminders alone are not enough; the write site remaps off-scope creates so
 * content is never stranded outside the artifact tree (and never depends on
 * the model copying afterward).
 *
 * Skill-owned visual output (`suppressArtifactTools`) is out of scope here —
 * that class is owned by `skill-workspace-policy` → `skill_output/`.
 */

import fs from "node:fs";
import path from "node:path";

import { toWorkspaceRelativePath } from "../tools/workspace/workspace-path-resolve.js";
import { CHAT_PROJECT_MANIFEST, type ChatDeliverableScope } from "./chat-session-layout.js";
import { isInsideWorkingFolder, normalizeWorkingFolderPath } from "./chat-working-folder-policy.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export interface ChatDeliverablePathPolicyOptions {
  deliverableScope: ChatDeliverableScope | null | undefined;
  /** When true, an active skill owns visual output — do not force artifacts/. */
  skillOwnsOutput?: boolean;
  /** Absolute chat workspace root — used to exempt existing off-scope files. */
  workspaceRoot?: string;
  /**
   * Session working folder (Cowork-style). Unreserved relative writes land here
   * instead of artifacts/; paths already under the folder are left alone.
   */
  workingFolder?: string | null;
}

/**
 * Normalize a write path for chat deliverable policy.
 *
 * When `workspaceRoot` is known, absolute-under-root paths become relative via
 * the shared workspace path plane — never by stripping `/`, which nests
 * `/Users/…/<root>/file` as `Users/…/<root>/file` inside the project.
 * Without a root, keep the legacy leading-slash-as-workspace-relative habit.
 */
function normalizeChatWritePath(relPath: string, workspaceRoot?: string): string {
  if (workspaceRoot?.trim()) {
    return toWorkspaceRelativePath(relPath, workspaceRoot);
  }
  return relPath.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "").trim();
}

const RESERVED_EXACT = new Set([
  "artifacts",
  "skill_output",
  "uploads",
  ".mokun",
  CHAT_PROJECT_MANIFEST
]);

/** Roots the chat agent may create under without remapping into artifacts/. */
export function isChatReservedWritePath(relPath: string, workspaceRoot?: string): boolean {
  const norm = normalizeChatWritePath(relPath, workspaceRoot);
  if (!norm) return true;
  if (RESERVED_EXACT.has(norm)) return true;
  if (
    norm.startsWith("artifacts/") ||
    norm.startsWith("skill_output/") ||
    norm.startsWith("uploads/") ||
    norm.startsWith(".mokun/")
  ) {
    return true;
  }
  return false;
}

function workspaceFileExists(relPath: string, workspaceRoot?: string): boolean {
  if (!workspaceRoot) return false;
  try {
    const logical = normalizeChatWritePath(relPath, workspaceRoot);
    if (path.isAbsolute(logical)) return false;
    return fs.existsSync(path.join(workspaceRoot, logical));
  } catch (error) {
    noteSuppressedError("chat-deliverable-path-policy.workspaceFileExists", error, "probe");
    return false;
  }
}

/**
 * Map a tool path onto the working folder when it is not a reserved chat
 * deliverable. Null means keep the original path (artifacts/, uploads/, or an
 * absolute path outside the folder).
 */
export function mapPathToWorkingFolder(
  requested: string,
  workingFolder: string | null | undefined,
  workspaceRoot?: string
): string | null {
  if (!workingFolder) return null;
  const raw = normalizeChatWritePath(requested, workspaceRoot);
  if (!raw) return workingFolder;
  if (isChatReservedWritePath(raw, workspaceRoot)) return null;
  if (raw === "." || raw === "./") return workingFolder;
  if (path.isAbsolute(raw) || raw.startsWith("~/")) {
    return isInsideWorkingFolder(raw, workingFolder) ? normalizeWorkingFolderPath(raw) : null;
  }
  const joined = path.resolve(workingFolder, raw);
  if (!isInsideWorkingFolder(joined, workingFolder)) return null;
  return joined;
}

/**
 * True when a *new* chat-mode write would land outside reserved deliverable
 * roots and should be redirected under `artifacts/`.
 */
export function shouldRedirectChatDeliverablePath(
  relPath: string | undefined,
  options: ChatDeliverablePathPolicyOptions
): boolean {
  if (!options.deliverableScope || !relPath?.trim()) return false;
  if (options.skillOwnsOutput) return false;
  const logical = normalizeChatWritePath(relPath, options.workspaceRoot);
  if (!logical || isChatReservedWritePath(logical, options.workspaceRoot)) return false;
  // Outside the session root: a write grant (project library) or a sandbox
  // refusal — never re-rooted under artifacts/.
  if (path.isAbsolute(logical)) return false;
  if (mapPathToWorkingFolder(logical, options.workingFolder, options.workspaceRoot)) {
    return false;
  }
  // Existing project/workspace files stay editable (audit/fix workflows).
  if (workspaceFileExists(logical, options.workspaceRoot)) return false;
  return true;
}

/** Map an off-scope path to a canonical artifacts/ target (preserve relative layout). */
export function suggestChatArtifactPath(relPath: string, workspaceRoot?: string): string {
  const logical = normalizeChatWritePath(relPath, workspaceRoot);
  if (!logical) return "artifacts/deliverable";
  if (logical === "artifacts" || logical.startsWith("artifacts/")) return logical;
  return `artifacts/${logical}`;
}

export interface ChatDeliverablePathRedirect {
  /** Path to use for the write (relative to the chat session root, or absolute in a grant). */
  path: string;
  redirected: boolean;
  from?: string;
  via?: "artifacts" | "working-folder";
}

/** Resolve the logical write path, remapping off-scope chat creates into artifacts/. */
export function resolveChatDeliverableWritePath(
  relPath: string,
  options: ChatDeliverablePathPolicyOptions
): ChatDeliverablePathRedirect {
  const normalized = normalizeChatWritePath(relPath, options.workspaceRoot);
  const mapped = mapPathToWorkingFolder(normalized, options.workingFolder, options.workspaceRoot);
  if (mapped) {
    return mapped === normalized
      ? { path: mapped, redirected: false }
      : { path: mapped, redirected: true, from: normalized, via: "working-folder" };
  }
  if (!shouldRedirectChatDeliverablePath(normalized, options)) {
    return { path: normalized || relPath, redirected: false };
  }
  const suggested = suggestChatArtifactPath(normalized, options.workspaceRoot);
  return { path: suggested, redirected: true, from: normalized, via: "artifacts" };
}

/** A write the host re-pointed: the typed fact behind the `path_redirected` outcome note. */
export interface PathRedirect {
  from: string;
  to: string;
  via: "artifacts" | "working-folder" | "project-library" | "name-taken";
}
