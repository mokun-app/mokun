// The moved chat's record in its new project: folder grants and transcript paths.
import { pathToFileURL } from "node:url";
import { canonicalizeSessionWorkspace } from "../../tools/workspace-write/session-workspace-scope.js";
import path from "node:path";
import type { MovePlan } from "./session-project-move.js";
import { CHATS_DIR } from "../../workspace/chat-session-layout.js";
import type { SessionData } from "../../sessions/session-data.js";
import { normalizeWorkspaceGrants } from "../../tools/sandbox-roots.js";
import { sessionWorkingFolder } from "../../sessions/session-grants.js";

// ── Record ──────────────────────────────────────────────────────────────────

type PathRule = { pattern: RegExp; to: string };

function pathRule(from: string, to: string): PathRule {
  const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Followed by anything but an id character: `chats/<id>` never matches `chats/<id>-copy`.
  return { pattern: new RegExp(`${escaped}(?![A-Za-z0-9_-])`, "g"), to };
}

/** Both spellings the transcript holds: the path itself and its file-URL form. */
function pathRules(from: string, to: string): PathRule[] {
  return [pathRule(from, to), pathRule(pathToFileURL(from).pathname, pathToFileURL(to).pathname)];
}

function rebaseValue(value: unknown, rules: readonly PathRule[]): unknown {
  if (typeof value === "string") {
    return rules.reduce(
      (text, rule) => (text.includes("/") ? text.replace(rule.pattern, () => rule.to) : text),
      value
    );
  }
  if (Array.isArray(value)) return value.map((entry) => rebaseValue(entry, rules));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, rebaseValue(entry, rules)])
    );
  }
  return value;
}

/** `folder` relative to the first of `roots` it lies inside (spelled as given or through links), else null. */
function relativeInside(folder: string, roots: readonly string[]): string | null {
  for (const root of roots) {
    for (const [inner, outer] of [
      [folder, root],
      [canonicalizeSessionWorkspace(folder), canonicalizeSessionWorkspace(root)]
    ] as const) {
      const relative = path.relative(outer, inner);
      if (relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))) {
        return relative;
      }
    }
  }
  return null;
}

/** Folders of the source project the chat keeps no access to: its tree minus the chat's own, and its read-only paths. */
function sourceOwned(plan: MovePlan): string[] {
  const readOnly = (plan.source?.readOnlyPaths ?? []).flatMap((entry) => {
    const entryPath = (entry as { path?: unknown } | null)?.path;
    return typeof entryPath === "string" && path.isAbsolute(entryPath) ? [entryPath] : [];
  });
  return [plan.sourceRoot, ...readOnly];
}

/** Every spelling of the chat's folder a record or transcript may hold (the index's, the record's, the canonical one). */
export function treeSpellings(plan: MovePlan, canonical: string): string[] {
  const roots = [plan.sourceRoot, plan.source?.rootPath].filter(
    (root): root is string => typeof root === "string"
  );
  return [
    ...new Set([
      canonical,
      ...roots.map((root) => path.join(path.resolve(root), CHATS_DIR, plan.sessionId))
    ])
  ];
}

export interface RecordMove {
  dropped: string[];
  /** `library/<name>` entries the chat had kept in the source project. */
  keptLeft: string[];
}

/**
 * The persisted record in its new project. Its working-folder grant follows the
 * chat's own tree, stays when it lies outside the source project and is dropped
 * (asked again) when it points into it. The transcript's absolute paths into
 * the chat's tree follow the move; the context baseline of the old project is
 * dropped so the next turn builds the new one's.
 */
export function rebaseRecord(
  data: SessionData,
  plan: MovePlan,
  trees: { from: string; spellings: readonly string[]; to: string },
  outcome: RecordMove
): void {
  const rules = trees.spellings.flatMap((spelling) => pathRules(spelling, trees.to));
  const owned = sourceOwned(plan);
  const place = (folder: string): string | null => {
    const inTree = relativeInside(folder, [trees.from, ...trees.spellings]);
    if (inTree !== null) return path.join(trees.to, inTree);
    return relativeInside(folder, owned) !== null ? null : folder;
  };
  const grants = normalizeWorkspaceGrants(data.grants).flatMap((grant) => {
    const moved = place(grant.path);
    if (moved === null) outcome.dropped.push(grant.path);
    return moved === null ? [] : [{ ...grant, path: moved }];
  });
  const folder = sessionWorkingFolder(data);
  const keptFolder = folder ? place(folder) : null;
  if (folder && keptFolder === null && !outcome.dropped.includes(folder))
    outcome.dropped.push(folder);
  delete data.workingFolder;
  delete data.grants;
  if (keptFolder) data.workingFolder = keptFolder;
  if (grants.length > 0) data.grants = grants;
  data.messages = rebaseValue(data.messages, rules) as SessionData["messages"];
  if (data.todos) data.todos = rebaseValue(data.todos, rules) as NonNullable<SessionData["todos"]>;
  delete data.contextEpoch;
  data.workspaceRoot = plan.targetRoot;
  data.projectName = path.basename(plan.targetRoot);
}
