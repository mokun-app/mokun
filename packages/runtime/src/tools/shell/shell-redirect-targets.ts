/**
 * The one reader of "which files does this shell line write through
 * redirection or `tee`". Parser-backed, so code inside `node -e '…x > 0…'`,
 * `python3 -c "…"` or a `python3 <<EOF` body is data, never a redirect. The
 * write policy, the permission allow-rule check and the outside-only
 * classifier all read it — separate raw-text regexes would disagree (an
 * unquoted one reads `failed > 0` as "write to file 0").
 */

import path from "node:path";
import { isWriteRedirect, parseShell } from "../../sandbox/shell/shell-parse.js";
import {
  stripLeadingEnvAssignments,
  tokenizeSegment
} from "../../sandbox/shell/shell-command-segments.js";

/**
 * The command with every here-document body removed (the `<<EOF` operator and
 * its closing delimiter stay). Bodies are stdin data; scanning them as
 * commands turns `if a > b:` into a write to `b`.
 */
export function stripHeredocBodies(command: string): string {
  const { source, ok, heredocs } = parseShell(command);
  if (!ok || source !== command || heredocs.length === 0) return command;
  let out = "";
  let at = 0;
  for (const { from, to } of heredocs) {
    out += command.slice(at, from);
    at = to;
  }
  return out + command.slice(at);
}

/**
 * File targets of output redirections in one segment: `>`, `>>`, `>|`, `&>`,
 * `N>`, `>&file`. Descriptor duplications (`2>&1`, `>&-`) and process
 * substitution `>(…)` write no file and are skipped; `/dev/null` is returned
 * as-is for callers to filter.
 */
export function segmentRedirectTargets(segment: string): string[] {
  const parse = parseShell(segment);
  if (!parse.ok)
    return [...segment.matchAll(RAW_REDIRECT_TARGET)].map((m) => m[1]!.replace(/["']/g, ""));
  return parse.redirects.flatMap((redirect) =>
    redirect.target !== undefined && isWriteRedirect(redirect.operator) ? [redirect.target] : []
  );
}

/** Output target in text the parser rejected: whatever follows a `>` that is not a descriptor duplication. */
const RAW_REDIRECT_TARGET = />>?\|?\s*(?!&)([^\s;&|<>()]+)/g;

/** Output redirection to a file (`>`, `>>`, `&>`, `>|`), not `/dev/null` or an fd dup. */
export function segmentRedirectsToFile(segment: string): boolean {
  return segmentRedirectTargets(segment).some((target) => target !== "/dev/null");
}

/** File arguments of a `tee` segment (`… | tee -a out.log`), up to the first redirection. */
export function segmentTeeTargets(segment: string): string[] {
  const tokens = tokenizeSegment(stripLeadingEnvAssignments(segment));
  const start = tokens.findIndex((token) => path.basename(token) === "tee");
  if (start === -1 || tokens.slice(0, start).some((token) => token !== "sudo")) return [];
  const targets: string[] = [];
  for (const token of tokens.slice(start + 1)) {
    if (/^\d*[<>&|;]/.test(token)) break;
    if (!token.startsWith("-")) targets.push(token);
  }
  return targets;
}

/** Every file a segment writes through redirection or `tee` (unfiltered). */
export function segmentShellWriteTargets(segment: string): string[] {
  return [...segmentRedirectTargets(segment), ...segmentTeeTargets(segment)];
}
