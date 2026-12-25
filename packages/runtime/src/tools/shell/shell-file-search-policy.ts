/**
 * Shell file-search classifier — content/name discovery that `workspace_search` /
 * `workspace_ls pattern=` would serve, spelled as `rg`/`grep`/`find`. It refuses
 * nothing: the permission plane asks on it without OS containment, and inside
 * the sandbox the result carries the tool preference as a note.
 *
 * SCOPE: `workspace_search` cannot reach outside the sandbox, so a search whose
 * path operands all resolve outside the workspace is not classified. This
 * mirrors the rule `shell-file-read-policy.ts` applies to pager reads.
 *
 * Out-of-workspace `find` stays owned by `shell-broad-find-policy.ts`.
 */

import {
  extractNestedShellCommands,
  splitShellCommandSegments,
  stripLeadingEnvAssignments,
  tokenizeSegment
} from "../../sandbox/shell/shell-command-segments.js";
import {
  buildShellPathContext,
  classifyShellPathLocation,
  looksLikePathOrVarArgument,
  type ShellPathContext
} from "./shell-path-resolution.js";

export interface ShellFileSearchPolicyResult {
  allowed: boolean;
}

/**
 * True when a shell segment is clearly workspace file discovery
 * (ripgrep/grep/find-name/fd/ag/git-grep).
 */
export function looksLikeWorkspaceFileSearchSegment(segment: string): boolean {
  const cleaned = stripLeadingEnvAssignments(segment);
  if (!cleaned) return false;

  if (/^(?:rg|ripgrep)\b/.test(cleaned)) return true;
  if (/^(?:grep|egrep|fgrep)\b/.test(cleaned)) return true;
  if (/^(?:ag|ack)\b/.test(cleaned)) return true;
  // `fd pattern` — not `fd` as a typo for something else with flags only.
  if (/^fd\b/.test(cleaned) && !/^fd\s+--help\b/.test(cleaned)) return true;
  if (/^git\s+grep\b/.test(cleaned)) return true;

  // find … -name/-path/-type f — discovery. Leave bare `find .` / depth listing alone.
  if (
    /\bfind\b/.test(cleaned) &&
    /\s-(?:name|iname|path|ipath|regex|iregex|type|perm|size|mtime|newer)\b/.test(cleaned)
  ) {
    return true;
  }

  return false;
}

export function looksLikeWorkspaceFileSearchShell(command: string): boolean {
  const trimmed = command.trim();
  if (!trimmed) return false;
  return splitShellCommandSegments(trimmed).some((segment) =>
    looksLikeWorkspaceFileSearchSegment(segment)
  );
}

/** Flags that consume the following token, so it is a value and not a path. */
const SEARCH_VALUE_FLAG_RE = /^-(?:e|f|m|A|B|C|d|g|t|T)$/;
/** `2>/dev/null`, `>out.txt`, `<in` — a redirect target is not a search operand. */
const REDIRECT_TOKEN_RE = /^\d*(?:>>|>|<)/;
const BARE_REDIRECT_TOKEN_RE = /^\d*(?:>>|>|<)$/;

/**
 * Explicit path operands of a search segment.
 *
 * Two argument shapes, and getting them backwards silently misreads the target:
 * - `grep`/`rg`/`fd`/`git grep` take `PATTERN [paths…]`, so the first non-flag
 *   token is the pattern — that keeps `grep "/usr/bin" file.txt` from reading
 *   as a search of `/usr/bin`.
 * - `find` takes `[paths…] EXPRESSION`, so the leading non-flag tokens ARE the
 *   paths and nothing is skipped.
 *
 * Tokens consumed by a value flag (`-e PATTERN`, `-f FILE`) are skipped too.
 * An empty result means the search targets the implicit cwd.
 */
export function searchPathOperands(segment: string): string[] {
  const cleaned = stripLeadingEnvAssignments(segment);
  if (!cleaned) return [];
  const tokens = tokenizeSegment(cleaned).slice(/^git\s+grep\b/.test(cleaned) ? 2 : 1);

  const operands: string[] = [];
  // `find` has no leading pattern to skip past.
  let patternSeen = /^find\b/.test(cleaned);
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    if (REDIRECT_TOKEN_RE.test(token)) {
      if (BARE_REDIRECT_TOKEN_RE.test(token)) i += 1;
      continue;
    }
    if (SEARCH_VALUE_FLAG_RE.test(token)) {
      // `-e PATTERN` supplies the pattern, so the next bare token IS a path.
      if (/^-(?:e|f)$/.test(token)) patternSeen = true;
      i += 1;
      continue;
    }
    if (token.startsWith("-")) continue;
    if (!patternSeen) {
      patternSeen = true;
      continue;
    }
    if (looksLikePathOrVarArgument(token)) operands.push(token);
  }
  return operands;
}

/**
 * True when the segment's search targets resolve outside the workspace (or
 * cannot be proven inside). Empty operands = implicit cwd = workspace unless
 * a `cd` left the segment elsewhere.
 *
 * Assignment-aware: `ENV=$HOME/.config/x; grep X "$ENV"` expands via the
 * shared path-resolution plane so skill-config greps are not trapped.
 * Unresolved `$VAR` is under-blocked — inventing "inside workspace" would
 * refuse a path the redirect cannot serve.
 */
function searchesOnlyOutsideWorkspace(segment: string, ctx: ShellPathContext): boolean {
  const operands = searchPathOperands(segment);
  // No operand searches the segment's own directory (which a `cd` may have moved out).
  if (operands.length === 0) return classifyShellPathLocation(".", ctx, segment) === "outside";
  return operands.every((operand) => {
    const loc = classifyShellPathLocation(operand, ctx, segment);
    return loc === "outside" || loc === "unknown";
  });
}

/**
 * Search-shaped segments with their pipeline position, including inside
 * substitutions.
 *
 * Position is what separates the two meanings of `grep`: at the head of a
 * pipeline it searches files, downstream of a `|` it filters whatever the
 * previous stage produced. `workspace_search` can do the first and cannot do
 * the second — it has no way to filter a shell variable.
 */
function searchCandidates(command: string): Array<{ segment: string; readsStdin: boolean }> {
  const out: Array<{ segment: string; readsStdin: boolean }> = [];
  const walk = (cmd: string, depth: number): void => {
    if (depth > 4) return;
    for (const pipeline of splitShellCommandSegments(cmd, { splitPipes: false })) {
      splitShellCommandSegments(pipeline).forEach((stage, index) => {
        out.push({ segment: stage, readsStdin: index > 0 });
        for (const inner of extractNestedShellCommands(stage)) walk(inner, depth + 1);
      });
    }
  };
  walk(command.trim(), 0);
  return out;
}

/**
 * Classify shell commands that are clearly in-workspace file/content discovery
 * (`allowed: false` = it is one). `workspaceRoot` keeps searches outside the
 * sandbox unclassified.
 */
export function checkShellFileSearchPolicy(
  command: string,
  workspaceRoot: string
): ShellFileSearchPolicyResult {
  const ctx = buildShellPathContext(command, workspaceRoot);
  const offending = searchCandidates(command).find(
    ({ segment, readsStdin }) =>
      looksLikeWorkspaceFileSearchSegment(segment) &&
      !searchesOnlyOutsideWorkspace(segment, ctx) &&
      // Downstream of a pipe with no path operand: a stdin filter, not discovery.
      !(readsStdin && searchPathOperands(segment).length === 0)
  );
  return { allowed: !offending };
}
