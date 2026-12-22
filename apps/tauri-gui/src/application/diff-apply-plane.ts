/**
 * Diff-Apply plane (Swift `DiffApplyPlane`): post-apply review helpers.
 * Pure — Undo goes through `revertCheckpointFile`; Open uses workspace-relative
 * paths. Do not invent pre-apply Accept/Reject staging here.
 */

import type { TurnFilesChangedFileView, TurnFilesChangedView } from "../domain/presentation.js";
import { uiText } from "../i18n/ui-text.js";
import { trimTrailing } from "../domain/char-trim.js";

export function visibleChangedFiles(
  summary: TurnFilesChangedView,
  revertedPaths: ReadonlySet<string>
): TurnFilesChangedFileView[] {
  return summary.files.filter((file) => !revertedPaths.has(file.path));
}

/** Wire paths are usually workspace-relative; tolerate absolute paths under the root. */
export function relativePathForEditor(
  filePath: string,
  workspaceRoot: string | null
): string | null {
  const path = filePath.trim();
  if (!path) return null;
  const root = workspaceRoot?.trim() ?? "";
  if (!root) return path.startsWith("/") ? null : path;
  const normalizedRoot = trimTrailing(root, "/");
  if (path === normalizedRoot) return null;
  if (path.startsWith(`${normalizedRoot}/`)) return path.slice(normalizedRoot.length + 1);
  if (path.startsWith("/")) return null;
  return path;
}

export function filesChangedHeaderTitle(visibleCount: number, revertedCount: number): string {
  const base = uiText("app.domain.diff.filesChanged", { count: visibleCount });
  return revertedCount === 0
    ? base
    : uiText("app.domain.diff.withUndone", {
        base,
        undone: uiText("app.domain.diff.undone", { count: revertedCount })
      });
}

/** Checkpoint run id on the nearest preceding user message (Swift parity). */
export function precedingUserCheckpointRunId(
  messages: ReadonlyArray<{ id: string; role: string; checkpointRunId?: string }>,
  assistantMessageId: string
): string | null {
  const index = messages.findIndex((message) => message.id === assistantMessageId);
  if (index < 0) return null;
  for (let i = index - 1; i >= 0; i -= 1) {
    const candidate = messages[i];
    if (candidate?.role === "user") {
      return typeof candidate.checkpointRunId === "string" && candidate.checkpointRunId.length > 0
        ? candidate.checkpointRunId
        : null;
    }
  }
  return null;
}

/** Write/diff tools only (Swift `DiffStatsPlane.isDiffStatTool`). */
export function isDiffStatTool(toolName: string | null | undefined): boolean {
  switch ((toolName ?? "").toLowerCase()) {
    case "workspace_edit":
    case "workspace_edit_anchored":
    case "workspace_replace":
    case "workspace_replace_symbol":
    case "workspace_write":
    case "workspace_create":
    case "workspace_append":
    case "git_diff":
      return true;
    default:
      return false;
  }
}

/** Write-tool message ids Review can hydrate via `fetchMessageDetails`. */
export interface DiffHydrationSource {
  messageId: string;
  toolName?: string;
  pathHint?: string;
}

/**
 * Swift `DiffStatsPlane.hydrationSources` — write-tool messages strictly between
 * the preceding user order and the assistant order (exclusive). Every write counts, repeats of
 * one path included: an earlier attempt that left no diff must not hide the call that did.
 */
export function collectDiffHydrationSources(
  messages: ReadonlyArray<{
    id: string;
    order: number;
    role: string;
    toolName?: string;
    presentation?: { icon?: string; targetPath?: string; subtitle?: string };
  }>,
  lowerOrder: number,
  upperOrder: number
): DiffHydrationSource[] {
  const sources: DiffHydrationSource[] = [];
  for (const msg of messages) {
    if (!(msg.order > lowerOrder && msg.order < upperOrder)) continue;
    const isTool = msg.role === "tool" || Boolean(msg.toolName);
    if (!isTool) continue;
    const isWrite = isDiffStatTool(msg.toolName) || msg.presentation?.icon === "write";
    if (!isWrite) continue;
    const rawHint = (msg.presentation?.targetPath ?? msg.presentation?.subtitle)?.trim();
    const pathHint = rawHint && rawHint.length > 0 ? rawHint : undefined;
    sources.push({
      messageId: msg.id,
      ...(msg.toolName ? { toolName: msg.toolName } : {}),
      ...(pathHint ? { pathHint } : {})
    });
  }
  return sources;
}

/** Preceding user order for a turn window (Swift bake `lower`). */
export function precedingUserOrder(
  messages: ReadonlyArray<{ id: string; role: string; order: number }>,
  assistantMessageId: string
): number {
  const index = messages.findIndex((message) => message.id === assistantMessageId);
  if (index < 0) return Number.NEGATIVE_INFINITY;
  for (let i = index - 1; i >= 0; i -= 1) {
    const candidate = messages[i];
    if (candidate?.role === "user") return candidate.order;
  }
  return Number.NEGATIVE_INFINITY;
}

/**
 * Prefer structured `diff`; otherwise keep tool text when it looks like a
 * unified diff (enough for Review sheet rendering).
 */
export function extractHydratedDiffText(details: {
  text?: string | null;
  diff?: string | null;
}): string | null {
  const structured = details.diff?.trim() ?? "";
  if (structured.length > 0) return structured;
  const text = details.text?.trim() ?? "";
  if (text.includes("@@") || text.includes("\n+++ ") || text.includes("\n--- ")) {
    return text;
  }
  return null;
}

/** Match a hydrated path hint to a Files Changed summary path. */
export function matchHydrationPath(
  pathHint: string | undefined,
  filePaths: readonly string[]
): string | null {
  if (!pathHint) return null;
  const hint = pathHint.trim();
  if (!hint) return null;
  if (filePaths.includes(hint)) return hint;
  const leaf = hint.split("/").filter(Boolean).at(-1);
  if (!leaf) return null;
  const byLeaf = filePaths.filter((path) => path === leaf || path.endsWith(`/${leaf}`));
  return byLeaf.length === 1 ? (byLeaf[0] ?? null) : null;
}

/** One file's own unified diff inside a multi-file write (runtime `fileDiffs`). */
export interface FileDiffBody {
  path: string;
  diff: string;
}

/** The heavy body of one write message (`fetchMessageDetails`) as Review reads it. */
export interface HydrationDetails {
  text?: string | null;
  diff?: string | null;
  fileDiffs?: ReadonlyArray<FileDiffBody> | null;
}

/**
 * The diffs one fetched write message contributes, each under the Files Changed path it belongs
 * to: a multi-file call hands every file its own section, a one-file call its whole diff under the
 * message's path hint (or the lone file of the summary).
 */
export function hydratedDiffsOf(
  details: HydrationDetails,
  pathHint: string | undefined,
  filePaths: readonly string[]
): FileDiffBody[] {
  if (details.fileDiffs && details.fileDiffs.length > 0) {
    const matched: FileDiffBody[] = [];
    for (const section of details.fileDiffs) {
      const path = matchHydrationPath(section.path, filePaths);
      if (path) matched.push({ path, diff: section.diff });
    }
    return matched;
  }
  const diff = extractHydratedDiffText(details);
  const path =
    matchHydrationPath(pathHint, filePaths) ?? (filePaths.length === 1 ? filePaths[0] : undefined);
  return diff && path ? [{ path, diff }] : [];
}
