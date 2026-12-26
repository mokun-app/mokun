import { commandFindsOutsideWorkspace } from "./shell-broad-find-policy.js";
import { segmentRedirectsToFile } from "./shell-redirect-targets.js";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { writeFileAtomic } from "../../utils/atomic-write.js";
import {
  commandContainsNestedShellExecution,
  shellCommandHasUnbalancedQuotes,
  splitShellCommandSegments
} from "../../sandbox/shell/shell-command-segments.js";
import { runnerCallLoadsForeignCode } from "./shell-runner-hazards.js";
import { classifyShellSafety, isPermanentlyAllowable } from "./shell-safety-policy.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

const GLOBAL_ALLOWED_COMMANDS_FILE = "shell-allowed-commands.json";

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

function getGlobalAllowedCommandsPath(configDir: string): string {
  return path.join(configDir, GLOBAL_ALLOWED_COMMANDS_FILE);
}

export function loadGlobalAllowedCommands(configDir: string): string[] {
  const filePath = getGlobalAllowedCommandsPath(configDir);
  if (!existsSync(filePath)) return [];
  try {
    const raw = JSON.parse(readFileSync(filePath, "utf8")) as unknown;
    if (Array.isArray(raw)) return normalizeAllowedCommands(raw);
    if (raw && typeof raw === "object") {
      return normalizeAllowedCommands((raw as { allowedCommands?: unknown }).allowedCommands);
    }
  } catch (error) {
    // Ignore corrupt global allowlist files; project/default settings still apply.
    noteSuppressedError("shell-allowlist-policy.loadGlobalAllowedCommands", error);
  }
  return [];
}

export function saveGlobalAllowedCommands(configDir: string, commands: string[]): void {
  mkdirSync(configDir, { recursive: true });
  writeFileAtomic(
    getGlobalAllowedCommandsPath(configDir),
    JSON.stringify(
      {
        schemaVersion: 1,
        allowedCommands: normalizeAllowedCommands(commands)
      },
      null,
      2
    )
  );
}

/** Merge or replace shell allowlist when settings sync from the GUI. */
export function resolveAllowedCommandsForSettingsUpdate(
  current: unknown,
  incoming: unknown,
  replaceAllowedCommands: boolean
): string[] {
  if (replaceAllowedCommands) {
    return mergeAllowedCommands(incoming, ["cd"]);
  }
  // Union merge: stale Settings snapshots must not drop prefixes added via the permission dialog.
  return mergeAllowedCommands(current, incoming, ["cd"]);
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

export function isShellCommandAllowed(
  command: string,
  allowedCommands: string[],
  workspaceRoot?: string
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
  const allowed = normalizeAllowedCommands(allowedCommands);
  const trimmedCommand = command.trim();
  if (trimmedCommand && allowed.includes(trimmedCommand)) return true;
  // Literal comparison, like the settings-rule matcher (shell-rule-match.ts):
  // a leading env assignment changes what runs (`NODE_OPTIONS=--require …`
  // loads code before `npm test`), so auto-consent covers the literal line —
  // never its env-prefixed variants.
  return segments.every(
    (segment) =>
      !runnerCallLoadsForeignCode(segment, workspaceRoot) &&
      allowed.some((prefix) => segmentCoveredByPrefix(segment, prefix))
  );
}
