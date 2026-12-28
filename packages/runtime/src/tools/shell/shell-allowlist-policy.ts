import { defaultSettings } from "../../settings/default-settings.js";
import { commandFindsOutsideWorkspace } from "./shell-broad-find-policy.js";
import { segmentsWithinRoots } from "./shell-read-only-roots.js";
import { segmentRedirectsToFile } from "./shell-redirect-targets.js";
import {
  commandContainsNestedShellExecution,
  shellCommandHasUnbalancedQuotes,
  splitShellCommandSegments
} from "../../sandbox/shell/shell-command-segments.js";
import { withoutGlobalOptions } from "../../sandbox/shell/shell-global-options.js";
import { commandLineWords, commandOf } from "../../sandbox/shell/shell-safety-commands.js";
import { runnerCallLoadsForeignCode } from "./shell-runner-hazards.js";
import { classifyShellSafety, isPermanentlyAllowable } from "./shell-safety-policy.js";

export function normalizeAllowedCommands(commands: unknown): string[] {
  if (!Array.isArray(commands)) return [];
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const command of commands) {
    if (typeof command !== "string") continue;
    const trimmed = command.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    normalized.push(trimmed);
  }
  return normalized;
}

export function mergeAllowedCommands(...lists: unknown[]): string[] {
  return normalizeAllowedCommands(
    lists.flatMap((list): unknown[] => (Array.isArray(list) ? list : []))
  );
}

/** Merge or replace shell allowlist when settings sync from the GUI. */
export function resolveAllowedCommandsForSettingsUpdate(
  current: unknown,
  incoming: unknown,
  replaceAllowedCommands: boolean
): string[] {
  if (replaceAllowedCommands) {
    return mergeAllowedCommands(incoming);
  }
  // Union merge: stale Settings snapshots must not drop prefixes added via the permission dialog.
  return mergeAllowedCommands(current, incoming);
}

/**
 * A here-document's opening line (`python3 - <<'PY'`, `node <<EOF`). The body
 * is not part of a segment, so such a line kept as an allowance would cover
 * every script ever fed to it; only the whole command, matched exactly, may.
 */
const HEREDOC_OPENER = /(^|\s)<<-?(?!<)\S/;

/** The literal prefix match the allowlist applies to one segment. */
export function segmentCoveredByPrefix(segment: string, prefix: string): boolean {
  if (HEREDOC_OPENER.test(prefix)) return false;
  return (
    segment === prefix || segment.startsWith(`${prefix} `) || segment.startsWith(`${prefix}\t`)
  );
}

/**
 * The top-level segments an allow rule or allowlist prefix may cover, or
 * undefined when the line hides a command (nested execution, an open quote) or
 * writes a file through a redirection: no allowance — prefix, exact wording or
 * settings rule — covers those. The one gate both matchers (this file and
 * `permissions/shell-rule-match.ts`) open with.
 */
export function coverableShellSegments(command: string): string[] | undefined {
  if (commandContainsNestedShellExecution(command)) return undefined;
  // An open quote leaves the segment boundaries unknowable — never auto-run.
  if (shellCommandHasUnbalancedQuotes(command)) return undefined;
  const segments = splitShellCommandSegments(command);
  if (segments.length === 0) return undefined;
  // `cat notes > ~/.bashrc` would otherwise ride a saved `cat ` prefix into an
  // unsandboxed write. `/dev/null` and fd dups stay covered.
  if (segments.some(segmentRedirectsToFile)) return undefined;
  return segments;
}

/** Where the shipped prefixes answer: the project and the granted folders, read from the folder the shell starts in. */
export interface ShippedAllowReach {
  roots: readonly string[];
  startDirectory?: string | undefined;
  /** Shipped prefixes the user allowed themselves: these answer everywhere, like any other of their own. */
  everywhere?: readonly string[] | undefined;
}

const SHIPPED_PREFIXES: ReadonlySet<string> = new Set(defaultSettings.allowedCommands);

/** A prefix Mokun ships; it answers for the project and the granted folders only. */
export function isShippedAllowPrefix(prefix: string): boolean {
  return SHIPPED_PREFIXES.has(prefix);
}

function answersInsideOnly(prefix: string, reach: ShippedAllowReach | undefined): boolean {
  return reach !== undefined && isShippedAllowPrefix(prefix) && !reach.everywhere?.includes(prefix);
}

/** `git push` in any spelling (`git -C app push`, `sudo git push`). */
function pushesCommits(segment: string): boolean {
  const call = commandOf(commandLineWords(segment));
  return call?.word === "git" && withoutGlobalOptions(["git", ...call.args])[1] === "push";
}

/**
 * Whether a prefix on the list answers a command. A push sends the user's work
 * to others, so only a prefix that names it (`git push`) does, never the
 * program alone.
 */
function prefixAnswers(segment: string, prefix: string): boolean {
  return (
    segmentCoveredByPrefix(segment, prefix) && (!pushesCommits(segment) || pushesCommits(prefix))
  );
}

/** Builtins that only set a status: beside another command (`npm test || true`) there is nothing to allow. */
const STATUS_ONLY_COMMANDS: ReadonlySet<string> = new Set(["true", "false", ":"]);

/**
 * The commands of a line the list does not answer. The user's own prefixes
 * answer everywhere; with a `reach`, a shipped one answers only a command that
 * provably stays inside it.
 */
export function shellSegmentsNotAllowed(
  segments: readonly string[],
  allowedCommands: readonly string[],
  workspaceRoot?: string,
  reach?: ShippedAllowReach
): string[] {
  const allowed = normalizeAllowedCommands(allowedCommands);
  const everywhere = allowed.filter((prefix) => !answersInsideOnly(prefix, reach));
  const insideOnly = allowed.filter((prefix) => answersInsideOnly(prefix, reach));
  const inside = reach ? segmentsWithinRoots(segments, reach.roots, reach.startDirectory) : [];
  const covers = (segment: string) => (prefix: string) => prefixAnswers(segment, prefix);
  // Literal comparison, like the settings-rule matcher (shell-rule-match.ts):
  // a leading env assignment changes what runs (`NODE_OPTIONS=--require …`
  // loads code before `npm test`), so auto-consent covers the literal line —
  // never its env-prefixed variants.
  return segments.filter(
    (segment, i) =>
      !(segments.length > 1 && STATUS_ONLY_COMMANDS.has(segment)) &&
      (runnerCallLoadsForeignCode(segment, workspaceRoot) ||
        !(everywhere.some(covers(segment)) || (inside[i] && insideOnly.some(covers(segment)))))
  );
}

export function isShellCommandAllowed(
  command: string,
  allowedCommands: string[],
  workspaceRoot?: string,
  reach?: ShippedAllowReach
): boolean {
  const segments = coverableShellSegments(command);
  if (segments === undefined) return false;
  // A `find` rooted outside the workspace is never auto-run. It is not refused
  // (a redirect could not serve it), so this is what keeps a
  // $HOME-wide sweep in front of a human instead of silently executing.
  if (workspaceRoot !== undefined && commandFindsOutsideWorkspace(command, workspaceRoot)) {
    return false;
  }
  // Destructive or credential-touching commands are never covered by a saved
  // allowance, however the prefix was worded.
  // The risk with `rm -rf` is not the first prompt, it is the fiftieth click —
  // a permanent allowance removes exactly the moment that protects you.
  if (workspaceRoot !== undefined) {
    if (!isPermanentlyAllowable(classifyShellSafety(command, workspaceRoot))) return false;
  }
  const line = command.trim();
  const wholeLineListed =
    line !== "" &&
    !answersInsideOnly(line, reach) &&
    normalizeAllowedCommands(allowedCommands).includes(line);
  return (
    wholeLineListed ||
    shellSegmentsNotAllowed(segments, allowedCommands, workspaceRoot, reach).length === 0
  );
}
