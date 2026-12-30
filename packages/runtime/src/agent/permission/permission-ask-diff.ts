/**
 * The diff a file-writing ask carries: what the call would change, read no
 * further than the call itself may read. No diff is never an error — the ask
 * is raised without one.
 */

import path from "node:path";

import {
  hasChangePreview,
  previewFileChanges,
  type FileChange,
  type PreviewAccess
} from "../../tools/definitions/handlers/write-change-preview.js";
import { readAppendSourceText } from "../../tools/definitions/handlers/workspace-append-source.js";
import { resolveValidatedWriteTarget } from "../../tools/artifact/write-target.js";
import { buildWorkspaceGrants, resolveGrantedReadPath } from "../../tools/sandbox-roots.js";
import { buildWriteDiffPreview } from "../../tools/workspace-write/diff-preview.js";
import { lineHoldsCredential } from "../../tools/credential-shape.js";
import { stripHiddenText } from "../../utils/hidden-text.js";
import { isCredentialFileName, isCredentialTemplateName } from "../../utils/redaction.js";
import { looksBinary } from "../../tools/workspace-read/utils.js";
import {
  canonicalizePathBearingArgs,
  parseToolArgumentsStrict
} from "../dialect/tool-arg-normalize.js";
import { extractPermissionFacts } from "../../permissions/permission-rules.js";
import { evaluateReadBoundary } from "../policy/path-boundary-policy.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { isEscapingRelative } from "@mokun/core";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { AssessmentDeps } from "./permission-call-assessment.js";

/** Longer diffs would weigh down every state frame the question travels in. */
const MAX_ASK_DIFF_CHARS = 400_000; // @provenance cap

/**
 * Whether this file's text may be shown: never a credential file's, and only
 * what the user's read rules and the read boundary open without a question.
 */
function mayRead(deps: AssessmentDeps, workspaceRoot: string, abs: string): boolean {
  if (isSecretFile(abs)) return false;
  const boundary = evaluateReadBoundary({
    paths: [abs],
    toolName: "workspace_read",
    workspaceRoot,
    allowedPathPrefixes: [
      ...(deps.getAllowedPathPrefixes?.() ?? []),
      ...(deps.getReadRoots?.() ?? [])
    ]
  });
  if (boundary.decision !== "allow") return false;
  const verdict = deps.engine.evaluate({
    tool: "workspace_read",
    risk: "low",
    path: abs,
    paths: [abs],
    access: "read",
    workspaceRoot,
    facts: extractPermissionFacts("workspace_read", { path: abs }, [], { workspaceRoot })
  });
  return verdict.decision === "allow";
}

/** Workspace-relative, else below the granted folder's name: never where the folder lies. */
function headerPath(abs: string, workspaceRoot: string, writeRoots: readonly string[]): string {
  for (const [root, name] of [
    [workspaceRoot, ""],
    ...writeRoots.map((granted) => [granted, path.basename(granted)])
  ] as [string, string][]) {
    const below = path.relative(root, abs);
    if (below && !isEscapingRelative(below)) {
      return path.join(name, below).split(path.sep).join("/");
    }
  }
  return path.basename(abs);
}

function previewAccess(deps: AssessmentDeps, workspaceRoot: string): PreviewAccess {
  const workingFolder = deps.getAllowedPathPrefixes?.()[0] ?? null;
  const grants = buildWorkspaceGrants({
    workingFolder,
    allowedWriteRoots: deps.getWriteRoots?.(),
    readOnlyRoots: deps.getReadRoots?.()
  });
  const writeRoots = grants.filter((grant) => grant.access === "write").map((grant) => grant.path);
  const readable = (abs: string): string => {
    if (!mayRead(deps, workspaceRoot, abs)) throw new Error("not readable without asking");
    return abs;
  };
  return {
    workspaceRoot,
    writeRoots,
    sessionId: deps.sessionId,
    target: (requested, profile, content) => {
      if (!requested.trim()) throw new Error("no path");
      const ctx = { workspaceRoot, grants };
      const resolved = resolveValidatedWriteTarget(requested, ctx, profile, content);
      const abs = readable(resolved.absPath);
      return { path: resolved.path, abs, label: headerPath(abs, workspaceRoot, writeRoots) };
    },
    sourceText: async (from, slots) => {
      readable(resolveGrantedReadPath(from, { workspaceRoot, grants }));
      const copied = await readAppendSourceText(from, { workspaceRoot, grants }, slots);
      if (!copied.ok) throw new Error(copied.error);
      return copied.text;
    }
  };
}

const isSecretFile = (abs: string): boolean => {
  const name = path.basename(abs);
  return isCredentialFileName(name) && !isCredentialTemplateName(name);
};

/** The unified diffs of the changes, joined like a tool row's; undefined when there is nothing to show. */
function joinedDiff(changes: readonly FileChange[]): string | undefined {
  const parts: string[] = [];
  let length = 0;
  for (const { label, before, after } of changes) {
    if (before === after) continue;
    if (looksBinary(after)) return undefined;
    const { diff } = buildWriteDiffPreview(before, after, label);
    if (!diff.trim()) continue;
    // A diff that would spell out a key is left out, like a flagged command's content.
    if (diff.split("\n").some((line) => lineHoldsCredential(line))) return undefined;
    length += diff.length;
    if (length > MAX_ASK_DIFF_CHARS) return undefined;
    parts.push(diff);
  }
  return parts.length > 0 ? parts.join("\n\n") : undefined;
}

/** The diff of a change that is already made, for a question asked after the write. */
export function madeChangeDiff(change: FileChange): string | undefined {
  if (isSecretFile(change.label)) return undefined;
  // Its header never says where a file outside the workspace lies.
  const label = path.isAbsolute(change.label) ? path.basename(change.label) : change.label;
  // What is written came from outside: nothing in it may make a line read as another.
  const before = change.before && stripHiddenText(change.before).text;
  return joinedDiff([{ label, before, after: stripHiddenText(change.after).text }]);
}

async function changesOf(call: ProviderToolCall, access: PreviewAccess): Promise<FileChange[]> {
  const toolName = call.function.name;
  const parsed = parseToolArgumentsStrict(call.function.arguments?.trim() ?? "", { toolName });
  if (!parsed.ok) throw new Error(parsed.error);
  return previewFileChanges(toolName, canonicalizePathBearingArgs(toolName, parsed.args), access);
}

/**
 * The diff of the calls one question covers. All of them or none: a part would
 * read as the whole, and calls on one file build on each other's result.
 */
export async function askDiff(
  calls: readonly ProviderToolCall[],
  deps: AssessmentDeps,
  workspaceRoot: string | undefined
): Promise<string | undefined> {
  if (!workspaceRoot || !calls.every((call) => hasChangePreview(call.function.name))) {
    return undefined;
  }
  try {
    const access = previewAccess(deps, workspaceRoot);
    const changes: FileChange[] = [];
    for (const call of calls) {
      const own = await changesOf(call, access);
      if (calls.length > 1) {
        const overlaps = own.some((next) => changes.some((held) => held.label === next.label));
        if (own.length === 0 || overlaps) return undefined;
      }
      changes.push(...own);
    }
    return joinedDiff(changes);
  } catch (error) {
    noteSuppressedError("permission-ask-diff.askDiff", error, "best-effort");
    return undefined;
  }
}
