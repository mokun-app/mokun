import {
  evaluateReadBoundary,
  evaluateWriteCallBoundary,
  externalReadPaths,
  writeBoundaryPaths,
  type PathBoundaryVerdict
} from "../policy/path-boundary-policy.js";
import { parseNormalizedToolArguments } from "../../tools/tool-arg-normalize.js";
import { toolCallWritesFiles } from "../../tools/tool-effects.js";

/**
 * The paths a call writes or reads outside the workspace, as the policy engine
 * judges them. A path-remember scope: a write consent covers reads; a read never
 * covers writes (`PolicyRule.access`).
 */
export function callPathSubject(
  toolName: string,
  argumentsJson: string
): {
  targetPath: string | undefined;
  readPaths: string[];
  subject: { path: string; paths: readonly string[]; access: "read" | "write" } | undefined;
  subjectAccess: "read" | "write";
} {
  const args = parseNormalizedToolArguments(argumentsJson ?? "", { toolName });
  // Every path the write boundary judges (scope arguments included, aliases
  // collapsed by the tool name): the call's access follows from them, never
  // from a lone `path` argument.
  const written = toolCallWritesFiles(toolName, args) ? writeBoundaryPaths(toolName, args) : [];
  const targetPath = written[0];
  // Folders a call declares it READS outside the workspace (run_analysis
  // `read`): the same boundary, the same dialog, "always allow" included. A
  // writing call is judged for them too; a stored rule must cover both halves.
  const readPaths = externalReadPaths(toolName, argumentsJson);
  const subjectAccess = targetPath ? ("write" as const) : ("read" as const);
  const first = targetPath ?? readPaths[0];
  const paths = targetPath ? [...new Set([...written, ...readPaths])] : readPaths;
  return {
    targetPath,
    readPaths,
    subject: first ? { path: first, paths, access: subjectAccess } : undefined,
    subjectAccess
  };
}

/**
 * The write/read path boundary for a call. A consent-bearing config wins; then
 * the normal path/read boundaries apply. A stored folder allow-rule skips the
 * path boundary — that is what "always allow this folder" does.
 */
export function resolveWriteReadBoundary(input: {
  toolName: string;
  toolArgumentsJson: string;
  readPaths: readonly string[];
  /** The engine matched a folder allow that covered every path of the call (`PolicyEvaluation.coversPaths`). */
  storedRuleCoversPaths: boolean;
  workspaceRoot: string | undefined;
  getAllowedPathPrefixes: (() => string[]) | undefined;
  getReadRoots: (() => string[]) | undefined;
  getWriteRoots?: (() => string[]) | undefined;
}): PathBoundaryVerdict | undefined {
  const written = evaluateWriteCallBoundary({
    toolName: input.toolName,
    args: input.toolArgumentsJson,
    ...(input.workspaceRoot ? { workspaceRoot: input.workspaceRoot } : {}),
    ...(input.getAllowedPathPrefixes || input.getWriteRoots
      ? {
          allowedPathPrefixes: [
            ...(input.getAllowedPathPrefixes?.() ?? []),
            ...(input.getWriteRoots?.() ?? [])
          ]
        }
      : {}),
    storedRuleCoversPaths: input.storedRuleCoversPaths
  });
  let read: PathBoundaryVerdict | undefined;
  if (input.readPaths.length > 0) {
    const verdict = evaluateReadBoundary({
      paths: input.readPaths,
      toolName: input.toolName,
      ...(input.workspaceRoot ? { workspaceRoot: input.workspaceRoot } : {}),
      allowedPathPrefixes: [
        ...(input.getAllowedPathPrefixes?.() ?? []),
        ...(input.getReadRoots?.() ?? [])
      ]
    });
    // A stored allow-rule answers the folder question, never a credential file's.
    read =
      !input.storedRuleCoversPaths || verdict.alwaysAsk || verdict.decision === "deny"
        ? verdict
        : undefined;
  }
  return stricterVerdict(written, read);
}

const STRICTNESS: Record<PathBoundaryVerdict["decision"], number> = { allow: 0, ask: 1, deny: 2 };

/** The write and the read half of one call are both judged; the stricter verdict stands. */
function stricterVerdict(
  a: PathBoundaryVerdict | undefined,
  b: PathBoundaryVerdict | undefined
): PathBoundaryVerdict | undefined {
  if (!a || !b) return a ?? b;
  const rank = (v: PathBoundaryVerdict): number =>
    STRICTNESS[v.decision] * 2 + (v.alwaysAsk === true ? 1 : 0);
  return rank(b) > rank(a) ? b : a;
}
