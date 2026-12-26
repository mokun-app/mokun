/**
 * Which words of one shell command segment name code it runs. A reference is
 * the command word itself when it is path-shaped (`./x.sh`,
 * `$CLAUDE_PROJECT_DIR/.claude/hooks/x.sh`) or the script argument of an
 * interpreter (`bash x.sh`, `node x.js`, `python3 x.py`, `npx tsx x.ts`).
 * Plain arguments (`prettier --write src/a.ts`) are data, not code, and are
 * not pinned. Interpreter options are skipped by their known arity
 * (`bash -o pipefail ./x.sh` runs `./x.sh`); an option whose arity is unknown
 * makes the segment unpinnable.
 */
import path from "node:path";
import {
  type WrapperSpec,
  type InterpreterSpec,
  WRAPPERS,
  LAUNCHERS,
  INTERPRETERS
} from "./hook-script-option-specs.js";
import { tokenizeSegment } from "../sandbox/shell/shell-command-segments.js";

const LAUNCHER_SUBCOMMANDS = new Set(["run", "exec", "dlx"]);
function skipWrapperOptions(
  tokens: readonly string[],
  start: number,
  spec: WrapperSpec
): { next: number; unpinnable?: string; query?: true } {
  let i = start;
  for (; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    if (token === "--") {
      i += 1;
      break;
    }
    if (!token.startsWith("-") || token === "-") break;
    if (spec.query?.test(token)) return { next: tokens.length, query: true };
    if (token.startsWith("--") && token.includes("=")) continue;
    if (spec.valued.includes(token)) {
      i += 1;
    } else if (
      token.length > 2 &&
      !token.startsWith("--") &&
      spec.valued.includes(token.slice(0, 2))
    ) {
      continue;
    } else if (
      !spec.flags.includes(token) &&
      !spec.flagPattern?.test(token) &&
      !isFlagCluster(token, spec.flags)
    ) {
      return { next: i, unpinnable: `option ${token} has an unknown number of arguments` };
    }
  }
  return { next: i + (spec.positional ?? 0) };
}

/**
 * Task runners execute what their manifest says (`npm run lint` runs
 * package.json's `lint`), so the manifest is pinned with the command. What the
 * manifest's scripts launch in turn is not followed.
 */
const RUNNER_MANIFESTS = new Map<string, readonly string[]>([
  ["npm", ["package.json"]],
  ["pnpm", ["package.json"]],
  ["yarn", ["package.json"]],
  ["make", ["Makefile", "makefile", "GNUmakefile"]],
  ["gmake", ["Makefile", "makefile", "GNUmakefile"]],
  ["just", ["justfile", "Justfile"]]
]);

/** The files `python -m a.b` can resolve to from the working directory. */
function pythonModuleCandidates(module: string): string[] {
  if (!/^[A-Za-z_][A-Za-z0-9_.]*$/.test(module)) return [];
  const parts = module.split(".");
  const base = parts.join("/");
  return [`${parts[0]}/__init__.py`, `${base}.py`, `${base}/__init__.py`, `${base}/__main__.py`];
}

interface SegmentAnalysis {
  /** Script tokens, unexpanded. */
  tokens: string[];
  /** Why the segment cannot be pinned, when an option's arity is unknown. */
  unpinnable?: string;
}

/** Unversioned name of an interpreter (`python3.12` → `python3`). */
function interpreterWord(token: string): string {
  const word = path.basename(token).toLowerCase();
  return /^python3\.[0-9]+$/.test(word) ? "python3" : word;
}

/**
 * Walk an interpreter's options and return the index of its program. Pinned
 * tokens (a path-shaped option value, a `-m` module's files, the `-f` script)
 * are pushed to `out`; `next: -1` means inline code / nothing left to pin.
 */
function skipInterpreterOptions(
  tokens: readonly string[],
  start: number,
  spec: InterpreterSpec,
  out: string[]
): { next: number; unpinnable?: string } {
  let i = start;
  for (; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    if (token === "--") return { next: i + 1 };
    if (!token.startsWith("-") && !(spec.plusOptions && /^\+[A-Za-z]$/.test(token))) break;
    if (spec.inline.includes(token) || isInlineCluster(token, spec)) return { next: -1 };
    if (spec.module && token === "-m") {
      out.push(...pythonModuleCandidates(tokens[i + 1] ?? ""));
      return { next: -1 };
    }
    if (spec.script?.includes(token)) {
      if (tokens[i + 1]) out.push(tokens[i + 1]!);
      return { next: -1 };
    }
    const equals = token.indexOf("=");
    if (token.startsWith("--") && equals > 0) {
      if (isExplicitPath(token.slice(equals + 1))) out.push(token.slice(equals + 1));
    } else if (spec.valued.includes(token)) {
      if (isExplicitPath(tokens[i + 1])) out.push(tokens[i + 1]!);
      i += 1;
    } else if (
      token.length > 2 &&
      !token.startsWith("--") &&
      spec.valued.includes(token.slice(0, 2))
    ) {
      // attached value: `-Wignore`, `-I./lib`
      if (isExplicitPath(token.slice(2))) out.push(token.slice(2));
    } else if (
      !spec.flags.includes(token) &&
      !spec.flagPattern?.test(token) &&
      !isFlagCluster(token, spec.flags)
    ) {
      return { next: i, unpinnable: `option ${token} has an unknown number of arguments` };
    }
  }
  return { next: i };
}

/** `./x.js`, `../x.js`, `/abs/x.js`, `$VAR/x.js` — not a bare package specifier like `ts-node/register`. */
function isExplicitPath(value: string | undefined): boolean {
  return value !== undefined && /^(\.{1,2}\/|\/|\$)/.test(value);
}

/** `-Eu`, `-OO`: several known single-letter flags in one token. */
function isFlagCluster(token: string, flags: readonly string[]): boolean {
  if (token.startsWith("--") || token.length < 3) return false;
  const sign = token[0]!;
  return [...token.slice(1)].every((letter) => flags.includes(`${sign}${letter}`));
}

/** `-lc`, `-euc`: known no-value flags ending in an inline-code option. */
function isInlineCluster(token: string, spec: InterpreterSpec): boolean {
  if (token.startsWith("--") || token.length < 3 || token[0] !== "-") return false;
  const letters = [...token.slice(1)];
  const last = letters.pop()!;
  return spec.inline.includes(`-${last}`) && letters.every((l) => spec.flags.includes(`-${l}`));
}

export function analyzeSegment(segment: string): SegmentAnalysis {
  const tokens = tokenizeSegment(segment);
  const out: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i]!;
    const wrapper = WRAPPERS.get(path.basename(token));
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(token)) {
      i += 1;
    } else if (wrapper) {
      const skipped = skipWrapperOptions(tokens, i + 1, wrapper);
      if (skipped.unpinnable) return { tokens: out, unpinnable: skipped.unpinnable };
      if (skipped.query) return { tokens: out };
      i = skipped.next;
    } else {
      break;
    }
  }
  for (let hops = 0; i < tokens.length && hops < 4; hops += 1) {
    const token = tokens[i]!;
    const word = interpreterWord(token);
    const manifests = RUNNER_MANIFESTS.get(word);
    if (manifests) out.push(...manifests);
    const launcher = LAUNCHERS.get(word);
    if (launcher) {
      const before = skipWrapperOptions(tokens, i + 1, launcher);
      if (before.unpinnable) return { tokens: out, unpinnable: before.unpinnable };
      i = before.next;
      if (LAUNCHER_SUBCOMMANDS.has(tokens[i] ?? "")) {
        const after = skipWrapperOptions(tokens, i + 1, launcher);
        if (after.unpinnable) return { tokens: out, unpinnable: after.unpinnable };
        i = after.next;
      }
      continue;
    }
    // `@scope/pkg` (npx, bunx) names a package, not a file.
    if (/[/$`]/.test(token) && !token.startsWith("@")) out.push(token);
    const spec = INTERPRETERS.get(word);
    if (!spec) break;
    const skipped = skipInterpreterOptions(tokens, i + 1, spec, out);
    if (skipped.unpinnable) return { tokens: out, unpinnable: skipped.unpinnable };
    if (skipped.next < 0) break;
    i = skipped.next;
    // `deno run x.ts`, `bun run x.ts`
    if (LAUNCHER_SUBCOMMANDS.has(tokens[i] ?? "")) {
      const run = skipInterpreterOptions(tokens, i + 1, spec, out);
      if (run.unpinnable) return { tokens: out, unpinnable: run.unpinnable };
      if (run.next < 0) break;
      i = run.next;
    }
    if (tokens[i]) out.push(tokens[i]!);
    break;
  }
  return { tokens: out };
}
