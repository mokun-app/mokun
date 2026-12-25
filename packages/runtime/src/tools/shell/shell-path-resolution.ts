/**
 * Shell path-resolution plane.
 *
 * Airlocks (search / read / write / high-rung deferral) may only refuse what
 * their redirect can serve. That requires knowing whether a path argument
 * lands inside the workspace — including when the model wrote:
 *
 *   ENV="$HOME/.config/last30days/.env"
 *   grep -q X "$ENV"
 *
 * Without assignment-aware expansion, `$ENV` is not path-shaped (no `/`),
 * search treats empty operands as implicit cwd and blocks, and write joins
 * `$ENV` under the workspace root. Both are false positives of the same class:
 * unresolved/indirection path tokens were never expanded.
 *
 * This plane owns one answer for every consumer:
 *   inside | outside | unknown
 *
 * Deny-airlocks UNDER-block on `unknown` (do not invent a location). That is
 * the same honesty rule already documented on the search/read airlocks.
 */

import { realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { noteSuppressedError } from "../../utils/unknown-error.js";
import {
  segmentCommandWord,
  splitShellCommandSegments
} from "../../sandbox/shell/shell-command-segments.js";
import { splitPureAndChain } from "./shell-and-chain.js";
import { isShellSyntaxToken } from "./shell-syntax-tokens.js";
import { segmentShellWriteTargets, stripHeredocBodies } from "./shell-redirect-targets.js";
import {
  canonicalizeFsPath,
  relativeInside,
  type CanonicalPath
} from "../../utils/path-identity.js";

/** Host vars safe to read during static command analysis (no process execution). */
const SAFE_HOST_ENV_KEYS = new Set(["HOME", "USER", "LOGNAME", "TMPDIR", "TMP", "TEMP", "PWD"]);

const MAX_EXPAND_DEPTH = 8; // @provenance cap

export type ShellPathLocation = "inside" | "outside" | "unknown";

export interface ShellPathContext {
  workspaceRoot: string;
  /** process.env subset + command-local / chain-local assignments. */
  env: Readonly<Record<string, string>>;
  /**
   * Working directory each command segment runs in after the `cd`s before it.
   * A segment absent here (or spelled in two directories) runs from the
   * workspace root — the closed answer.
   */
  cwdBySegment: ReadonlyMap<string, string>;
}

const ASSIGNMENT_RE =
  /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(?:"([^"]*)"|'([^']*)'|([^\s]+))\s*$/;

/**
 * Peel pure `VAR=value` / `export VAR=value` segments and leading assignments
 * on command segments into a binding map. Values are stored raw (still may
 * contain `$HOME` / `$OTHER`); expansion happens at use time.
 */
export function collectShellAssignments(
  command: string,
  seedEnv?: Readonly<Record<string, string>>
): Record<string, string> {
  const env: Record<string, string> = { ...(seedEnv ?? {}) };
  for (const segment of splitShellCommandSegments(command.trim())) {
    const trimmed = segment.trim();
    const pure = trimmed.match(ASSIGNMENT_RE);
    if (pure) {
      const key = pure[1]!;
      const value = pure[2] ?? pure[3] ?? pure[4] ?? "";
      env[key] = value;
      continue;
    }
    // Leading assignments on a real command: `ENV=… grep …`
    let remaining = trimmed;
    while (/^(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*=/.test(remaining)) {
      const match = remaining.match(
        /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(?:"([^"]*)"|'([^']*)'|([^\s]+))\s*/
      );
      if (!match) break;
      env[match[1]!] = match[2] ?? match[3] ?? match[4] ?? "";
      remaining = remaining.slice(match[0].length).trimStart();
    }
  }
  return env;
}

function seedSafeHostEnv(processEnv: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of SAFE_HOST_ENV_KEYS) {
    const value = processEnv[key];
    if (typeof value === "string" && value.length > 0) out[key] = value;
  }
  if (!out.HOME) out.HOME = os.homedir();
  return out;
}

export function buildShellPathContext(
  command: string,
  workspaceRoot: string,
  processEnv: NodeJS.ProcessEnv = process.env
): ShellPathContext {
  const root = path.normalize(workspaceRoot);
  const home = seedSafeHostEnv(processEnv).HOME;
  return {
    workspaceRoot: root,
    env: collectShellAssignments(command, seedSafeHostEnv(processEnv)),
    cwdBySegment: processEnv.CDPATH ? new Map() : collectSegmentCwds(command, root, home)
  };
}

const CD_STEP_RE = /^cd(?:\s+("[^"]*"|'[^']*'|[^\s"']+))?\s*$/;

/**
 * The directory a `cd` operand names, or null when the text does not settle
 * it: flags, `-`, `~user`/`~+`/`~-`, globs, backslashes, `..`, substitutions, a
 * variable that is not a literal assigned earlier in the chain.
 */
function literalCdTarget(
  step: string,
  cwd: string,
  literals: Readonly<Record<string, string>>
): string | null {
  const operand = CD_STEP_RE.exec(step)?.[1];
  if (!operand || (operand.startsWith("'") && /[$`]/.test(operand))) return null;
  const inner = operand.replace(/^['"]|['"]$/g, "");
  if (
    inner.startsWith("-") ||
    (inner.startsWith("~") && inner !== "~" && !inner.startsWith("~/"))
  ) {
    return null;
  }
  const target = expandShellPathValue(operand, {
    workspaceRoot: cwd,
    env: literals,
    cwdBySegment: new Map()
  });
  // `..` is logical in the shell and physical after a link: neither is knowable here.
  if (!target || /[*?[\]{}$`\\]/.test(target) || target.split("/").includes("..")) return null;
  return path.normalize(path.isAbsolute(target) ? target : path.join(cwd, target));
}

/** The symlink-resolved identity of a directory that may not exist yet. */
function canonicalDirectory(dir: string): CanonicalPath {
  let resolved = dir;
  try {
    resolved = realpathSync.native(dir);
  } catch (error) {
    noteSuppressedError("shell-path-resolution.canonicalDirectory", error, "probe");
  }
  return canonicalizeFsPath(resolved);
}

/**
 * The directory a `cd` to `target` leaves the shell in, in the form the
 * classifier compares: a path under `root` when it is inside the workspace by
 * identity (aliases like /var → /private/var, case-folded volumes, a link from
 * outside), its real location otherwise. null when the text spells a place
 * inside the workspace that is really elsewhere (a workspace symlink pointing
 * out): nothing after it can be judged.
 */
function settledCwd(target: string, root: string, canonRoot: CanonicalPath): string | null {
  const canon = canonicalDirectory(target);
  const rel = relativeInside(canonRoot, canon);
  const spelledInside = target === root || target.startsWith(root + path.sep);
  if (rel !== null) return path.join(root, rel);
  return spelledInside ? null : canon.path;
}

/**
 * Which directory each segment runs in, for a command that is a straight
 * `a && b && c` chain: a `cd` carries to the segments after it, which only run
 * if it succeeded. Any other shape (see `splitPureAndChain`) tracks nothing —
 * every relative path stays judged against the workspace root. So does a chain
 * that could change what a `cd` means: it creates a link (`ln`), or names
 * `HOME` anywhere but in a plain `HOME=…` assignment. A `cd` operand must be a
 * literal, and each target is resolved through symlinks before it is trusted.
 * A segment spelled in two directories is judged from the root.
 */
function collectSegmentCwds(command: string, root: string, home: string | undefined) {
  const bySegment = new Map<string, string>();
  const parts = splitPureAndChain(stripHeredocBodies(command.trim()).trim());
  if (!parts) return bySegment;
  const plain = (part: string) => ASSIGNMENT_RE.test(part);
  if (parts.some((part) => segmentCommandWord(part) === "ln")) return bySegment;
  if (parts.some((part) => !plain(part) && part.includes("HOME"))) return bySegment;
  const canonRoot = canonicalDirectory(root);
  const literals: Record<string, string> = home ? { HOME: home } : {};
  let cwd = root;
  for (const part of parts) {
    const assignment = ASSIGNMENT_RE.exec(part);
    if (assignment) {
      const value = assignment[2] ?? assignment[3] ?? assignment[4] ?? "";
      if (/[$`*?[]/.test(value)) return new Map();
      literals[assignment[1]!] = value;
      continue;
    }
    if (/^cd(?:\s|$)/.test(part)) {
      const target = literalCdTarget(part, cwd, literals);
      const settled = target === null ? null : settledCwd(target, root, canonRoot);
      if (settled === null) return new Map();
      cwd = settled;
      continue;
    }
    for (const stage of splitShellCommandSegments(part)) {
      bySegment.set(stage, bySegment.has(stage) && bySegment.get(stage) !== cwd ? root : cwd);
    }
  }
  return bySegment;
}

/** Absolute form of an expanded path, relative ones taken from the segment's directory. */
function absoluteShellPath(expanded: string, ctx: ShellPathContext, segment?: string): string {
  if (path.isAbsolute(expanded)) return path.normalize(expanded);
  const base = (segment !== undefined && ctx.cwdBySegment.get(segment)) || ctx.workspaceRoot;
  return path.normalize(path.join(base, expanded));
}

const VAR_TOKEN_RE = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g;

/**
 * Expand `~`, `$HOME`, `$ENV`, `${VAR}` using the path context. Returns null
 * when any referenced var is missing or the value still contains dynamic
 * substitution (`$(…)`, backticks) — callers treat that as `unknown`.
 */
export function expandShellPathValue(raw: string, ctx: ShellPathContext, depth = 0): string | null {
  if (depth > MAX_EXPAND_DEPTH) return null;
  let trimmed = raw.trim().replace(/^['"]|['"]$/g, "");
  if (!trimmed) return null;
  // Dynamic substitution — do not pretend to know the result.
  if (/\$\(|`/.test(trimmed)) return null;

  if (trimmed === "~") return ctx.env.HOME ?? os.homedir();
  if (trimmed.startsWith("~/")) {
    const home = ctx.env.HOME ?? os.homedir();
    trimmed = path.join(home, trimmed.slice(2));
  }

  let unresolved = false;
  trimmed = trimmed.replace(VAR_TOKEN_RE, (_whole, braced: string, bare: string) => {
    const key = braced || bare;
    const value = ctx.env[key];
    if (value === undefined) {
      unresolved = true;
      return "";
    }
    const nested = expandShellPathValue(value, ctx, depth + 1);
    if (nested === null) {
      unresolved = true;
      return "";
    }
    return nested;
  });
  if (unresolved) return null;
  return trimmed;
}

/** True when a token is a bare `$VAR` / `${VAR}` reference (path indirection). */
export function looksLikeShellVarReference(token: string): boolean {
  const trimmed = token.trim().replace(/^['"]|['"]$/g, "");
  return (
    /^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/.test(trimmed) || /^\$[A-Za-z_][A-Za-z0-9_]*$/.test(trimmed)
  );
}

/**
 * Classify where a shell path argument lands relative to the workspace.
 * `segment` is the command segment the path was read from: a relative path is
 * taken from the directory a preceding `cd` left that segment in.
 *
 * - `inside` / `outside` — expanded and compared to workspaceRoot
 * - `unknown` — unresolved var, dynamic substitution, or empty
 */
export function classifyShellPathLocation(
  rawPath: string,
  ctx: ShellPathContext,
  segment?: string
): ShellPathLocation {
  const expanded = expandShellPathValue(rawPath, ctx);
  if (expanded === null || expanded === "") return "unknown";
  const root = path.normalize(ctx.workspaceRoot);
  const abs = absoluteShellPath(expanded, ctx, segment);
  if (abs === root || abs.startsWith(root + path.sep)) return "inside";
  return "outside";
}

/**
 * Resolve a write/read target to a workspace-relative path, or null when the
 * target is outside / unknown (deny-airlocks must not invent a location).
 */
export function resolveWorkspaceRelativePath(
  rawPath: string,
  ctx: ShellPathContext,
  segment?: string
): string | null {
  const expanded = expandShellPathValue(rawPath, ctx);
  if (expanded === null || expanded === "") return null;
  const root = path.normalize(ctx.workspaceRoot);
  const abs = absoluteShellPath(expanded, ctx, segment);
  if (abs !== root && !abs.startsWith(root + path.sep)) return null;
  return path.relative(root, abs).replace(/\\/g, "/") || ".";
}

/**
 * Path-shaped for airlock operand collection: classic path shape, OR a shell
 * var reference that may expand to a path (assignment-aware consumers decide).
 */
export function looksLikePathOrVarArgument(token: string): boolean {
  if (!token || token.startsWith("-")) return false;
  if (/^\d+$/.test(token)) return false;
  if (looksLikeShellVarReference(token)) return true;
  if (token.includes("/")) return true;
  return /\.[A-Za-z0-9_]{1,8}$/.test(token);
}

// ── Outside-only file touches ────────────────────────────────────────────────
// A shell command whose every classifiable file touch lands outside the
// workspace (`/tmp` scripts, `$TMPDIR`). The exploration plane steers that
// after a workspace write — it feels like progress but changes nothing the
// user owns (`explore-budget-policy.ts`).

const DEV_NULL_RE = /^\/dev\/(?:null|stdout|stderr)$/i;

function isNonFileSink(target: string): boolean {
  const t = target.trim();
  if (!t) return true;
  if (DEV_NULL_RE.test(t)) return true;
  if (/^&\d+$/.test(t)) return true;
  if (isShellSyntaxToken(t)) return true;
  return false;
}

/**
 * File-touch targets including `/tmp` (write policy allows those; this plane
 * still needs them for outside-only classification).
 *
 * Deliberately does NOT harvest bare relative filenames from command bodies —
 * `console.log` inside a heredoc is not a file path, and treating it as one
 * would falsely mark outside-only theater as in-workspace.
 */
function extractShellFileTouchTargets(command: string): string[] {
  const targets: string[] = [];
  const push = (raw: string | undefined) => {
    const t = (raw ?? "").replace(/^['"]|['"]$/g, "").trim();
    if (t && !isNonFileSink(t) && !t.startsWith("-")) targets.push(t);
  };

  for (const segment of splitShellCommandSegments(stripHeredocBodies(command.trim()))) {
    for (const target of segmentShellWriteTargets(segment)) push(target);
  }

  const interpreterPatterns: RegExp[] = [
    /\bopen\s*\(\s*r?['"]([^'"]+)['"]\s*,\s*(?:mode\s*=\s*)?r?['"][rbt+]*[wax+][rbtwax+]*['"]/g,
    /\bPath\s*\(\s*['"]([^'"]+)['"]\s*\)\s*\.\s*write(?:_text|_bytes)?\s*\(/g,
    /\b(?:fs\.)?(?:writeFile|appendFile)(?:Sync)?\s*\(\s*['"]([^'"]+)['"]/g
  ];
  for (const re of interpreterPatterns) {
    let match: RegExpExecArray | null;
    const copy = new RegExp(re.source, re.flags);
    while ((match = copy.exec(command)) !== null) push(match[1]);
  }

  // Absolute host-temp / $TMPDIR tokens (e.g. `node /tmp/test.js`).
  const absTemp =
    /(?:^|[\s"'=])(\/(?:tmp|var\/folders|private\/tmp)\/[^\s|;&]+|\$\{?(?:TMPDIR|TMP|TEMP)\}?\/[^\s|;&]+)/g;
  let absMatch: RegExpExecArray | null;
  while ((absMatch = absTemp.exec(command)) !== null) push(absMatch[1]);

  return [...new Set(targets)];
}

/**
 * True when every classifiable file touch in `command` is outside the
 * workspace. `"unknown"` → false (under-block honesty — do not invent outside).
 */
export function isOutsideOnlyShellCommand(command: string, workspaceRoot: string): boolean {
  if (!command.trim()) return false;
  const targets = extractShellFileTouchTargets(command);
  if (targets.length === 0) return false;
  const ctx = buildShellPathContext(command, workspaceRoot);
  let sawOutside = false;
  for (const target of targets) {
    const loc = classifyShellPathLocation(target, ctx);
    if (loc === "inside" || loc === "unknown") return false;
    sawOutside = true;
  }
  return sawOutside;
}
