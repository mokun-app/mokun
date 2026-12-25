/**
 * Shell file-read escape — `cat`/`head`/… of workspace files instead of
 * `workspace_read`.
 *
 * Two predicates with deliberately different widths:
 *
 * - `looksLikeShellFileRead*` (broad) classifies anything that dumps file
 *   content, including `git show`, `awk`, and `python -c open().read()`. It
 *   feeds the discovery-craft high-rung recovery path, where the cost of a
 *   false positive is one deferred call inside an already-armed recovery.
 * - `checkShellFileReadPolicy` (narrow) classifies plain pager reads of paths
 *   that resolve inside the workspace. It refuses nothing: the permission plane
 *   asks on it without OS containment, and inside the sandbox the result
 *   carries the tool preference as a note (`shell-file-access.ts`).
 *   `cat /var/folders/…/next-panic.log` stays unclassified — reading host files
 *   outside the workspace is not what `workspace_read` is for.
 */

import {
  findMatchingSegment,
  splitShellCommandSegments,
  stripLeadingEnvAssignments,
  tokenizeSegment
} from "../../sandbox/shell/shell-command-segments.js";
import {
  looksLikeWorkspaceFileSearchSegment,
  searchPathOperands
} from "./shell-file-search-policy.js";
import {
  buildShellPathContext,
  classifyShellPathLocation,
  looksLikePathOrVarArgument,
  type ShellPathContext
} from "./shell-path-resolution.js";

export interface ShellFileReadPolicyResult {
  allowed: boolean;
}

/**
 * True when a shell segment dumps file contents (read escape), not a write,
 * heredoc, or unrelated command.
 */
export function looksLikeShellFileReadSegment(segment: string): boolean {
  const cleaned = stripLeadingEnvAssignments(segment);
  if (!cleaned) return false;

  // Heredocs / here-strings are input to the command, not workspace file reads.
  if (/(?:<<|<<<)/.test(cleaned)) return false;
  // Redirects that create/overwrite files are writes, not reads.
  if (/(?:^|[^\d])>{1,2}\s*\S+/.test(cleaned) && /^(?:cat|tee)\b/.test(cleaned)) {
    return false;
  }

  // Classic pagers / dumpers with a path-like argument.
  if (/^(?:cat|head|tail|less|more|bat|nl|tac|type)\b/.test(cleaned) && /\s+\S+/.test(cleaned)) {
    return true;
  }

  // `git show` / `git cat-file -p` dump blob contents.
  if (/^git\s+show\b/.test(cleaned)) return true;
  if (/^git\s+cat-file\b/.test(cleaned) && /\s+-p\b/.test(cleaned)) return true;

  // `awk`/`gawk` printing a file (path as last arg; skip `-f script.awk`).
  if (
    /^(?:awk|gawk|nawk)\b/.test(cleaned) &&
    !/\s-f\s+\S+/.test(cleaned) &&
    /\s+\S+\s*$/.test(cleaned)
  ) {
    return true;
  }

  // `sed -n '1,40p' path` / `sed -n p path` — print ranges.
  if (/^sed\b/.test(cleaned) && /\s-[^\s]*n\b/.test(cleaned) && /\s+\S+\s*$/.test(cleaned)) {
    return true;
  }

  // python -c "…open(path).read()…"
  if (
    /^(?:python3?|node)\b/.test(cleaned) &&
    /\bopen\s*\(/.test(cleaned) &&
    /\.read\s*\(/.test(cleaned)
  ) {
    return true;
  }

  return false;
}

export function looksLikeShellFileReadCommand(command: string): boolean {
  const trimmed = command.trim();
  if (!trimmed) return false;
  return splitShellCommandSegments(trimmed).some((segment) =>
    looksLikeShellFileReadSegment(segment)
  );
}

/** Pagers whose only job is to print a file — the narrow always-on set. */
const PAGER_READ_RE = /^(?:cat|head|tail|less|more|bat|nl|tac)\b/;
/**
 * Flags that MAY consume the following token (`head -n 40 file`). Whether they
 * actually do is binary-dependent — `-n` takes a count for `head`/`tail` but is
 * a boolean "number the lines" for `cat`/`nl` — so the value is only swallowed
 * when it is numeric, which is the only shape these flags accept.
 */
const VALUE_FLAG_RE = /^-(?:n|c|C|A|B|s)$/;

/** Path arguments of a plain pager read, or null when the segment is not one. */
export function pagerReadTargets(segment: string): string[] | null {
  const cleaned = stripLeadingEnvAssignments(segment);
  if (!PAGER_READ_RE.test(cleaned)) return null;
  // Redirects make this a write, and heredocs feed input rather than read a file.
  if (/(?:<<|<<<)/.test(cleaned)) return null;
  if (/(?:^|[^\d])>{1,2}\s*\S+/.test(cleaned)) return null;

  const tokens = tokenizeSegment(cleaned).slice(1);
  const targets: string[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    if (VALUE_FLAG_RE.test(token)) {
      if (/^\d+$/.test(tokens[i + 1] ?? "")) i += 1;
      continue;
    }
    if (looksLikePathOrVarArgument(token)) targets.push(token);
  }
  return targets;
}

/**
 * Files a segment prints or searches: a pager's operands, a search's path
 * operands, the file of a `sed -n` / `awk` print. A search without operand
 * reads the working folder, which has no name here (its output lists files).
 */
export function shellContentReadTargets(segment: string): string[] {
  const pager = pagerReadTargets(segment);
  if (pager) return pager;
  if (looksLikeWorkspaceFileSearchSegment(segment)) return searchPathOperands(segment);
  if (!looksLikeShellFileReadSegment(segment)) return [];
  const cleaned = stripLeadingEnvAssignments(segment);
  if (!/^(?:sed|awk|gawk|nawk)\b/.test(cleaned)) return [];
  const last = tokenizeSegment(cleaned).at(-1) ?? "";
  return looksLikePathOrVarArgument(last) ? [last] : [];
}

/**
 * Every path-shaped operand of a segment (an `--opt=value` counts by its value),
 * whatever the program: a program that is handed a file may print or transform
 * it, and none of that is knowable from its name.
 */
export function shellPathOperands(segment: string): string[] {
  const tokens = tokenizeSegment(stripLeadingEnvAssignments(segment)).slice(1);
  return tokens
    .map((token) => (token.startsWith("--") ? token.slice(token.indexOf("=") + 1) : token))
    .filter(looksLikePathOrVarArgument);
}

function isWorkspacePagerRead(segment: string, ctx: ShellPathContext): boolean {
  const targets = pagerReadTargets(segment);
  if (!targets || targets.length === 0) return false;
  // Only what workspace_read can serve counts — outside / unknown stay allowed.
  return targets.some((target) => classifyShellPathLocation(target, ctx, segment) === "inside");
}

/**
 * Classifies in-workspace pager reads (`allowed: false` = it is one). Deliberately
 * narrow (pagers only); interpreter dumps (`python -c open().read()`) stay in the
 * explore/discovery accounting via `looksLikeShellFileRead*`.
 */
export function checkShellFileReadPolicy(
  command: string,
  workspaceRoot: string
): ShellFileReadPolicyResult {
  const trimmed = command.trim();
  if (!trimmed) return { allowed: true };
  const ctx = buildShellPathContext(trimmed, workspaceRoot);
  const offending = findMatchingSegment(trimmed, (segment) => isWorkspacePagerRead(segment, ctx));
  if (!offending) return { allowed: true };
  return { allowed: false };
}

/**
 * True when a shell file-dump substitutes for `workspace_read` — i.e. at least
 * one dump segment targets the workspace or has no resolvable outside-only
 * targets (implicit cwd / unparsed open).
 *
 * High-rung deferral uses this so out-of-workspace dumps (skill packages,
 * `~/.config`, `/tmp`) are not blocked for a locate plane that cannot serve them.
 */
export function shellFileDumpTargetsWorkspace(command: string, workspaceRoot: string): boolean {
  const trimmed = command.trim();
  if (!trimmed || !looksLikeShellFileReadCommand(trimmed)) return false;
  const ctx = buildShellPathContext(trimmed, workspaceRoot);
  for (const segment of splitShellCommandSegments(trimmed)) {
    if (!looksLikeShellFileReadSegment(segment)) continue;
    const pagerTargets = pagerReadTargets(segment);
    if (pagerTargets) {
      if (pagerTargets.length === 0) return true;
      for (const target of pagerTargets) {
        const loc = classifyShellPathLocation(target, ctx, segment);
        if (loc === "inside" || loc === "unknown") return true;
      }
      continue;
    }
    // Non-pager dumps (git show, python open().read(), …): without a reliable
    // outside-only target list, treat as a workspace substitute.
    return true;
  }
  return false;
}
