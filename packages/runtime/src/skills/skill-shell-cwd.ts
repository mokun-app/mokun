import fs from "node:fs";
import path from "node:path";

import { skillOutputRootOf, type ChatDeliverableScope } from "../workspace/chat-session-layout.js";
import { quotePosixShellArg } from "../sandbox/linux-bwrap.js";
import { escapeRegExp, replaceLiteral } from "../utils/literal-string.js";
import { rewriteHarnessSkillInstallPaths } from "./skill-path-resolve.js";
import { type SkillPathLookup } from "../utils/skill-grant-roots.js";
import { quoteHarnessPathVariables } from "./skill-shell-path-quoting.js";
import { ensureSkillStateDir, getHomeDir, getSkillStateDir } from "../utils/skill-paths.js";
import { trimTrailing } from "../utils/char-trim.js";

export type RewriteShellSkillOutputOptions = {
  /** Absolute skill_output root of this chat (collapse abs paths). */
  skillOutputAbs?: string;
};

/**
 * The shell's cwd is the workspace, or the user's working folder when one is
 * attached, so a relative `skill_output/…` could land in that folder instead of
 * the chat's. Rewrite shell references to `$MOKUN_SKILL_OUTPUT` (the chat's
 * absolute skill_output root) so cp/ls/find hit the chat's folder from any cwd
 * (or after a model-written `cd`).
 *
 * Only rewrite relative deliverable roots (`skill_output/...`). Never rewrite a
 * `skill_output` path *segment* already under `/`, or absolute paths get
 * doubled: `.../skill_output` → `.../$MOKUN_SKILL_OUTPUT` → `.../<abs>/...`.
 */
export function rewriteShellSkillOutputPaths(
  command: string,
  scoped: boolean,
  options?: RewriteShellSkillOutputOptions
): string {
  if (!scoped || command.includes("$MOKUN_SKILL_OUTPUT")) return command;
  let out = command;

  const skillOutputAbs =
    options?.skillOutputAbs === undefined ? undefined : trimTrailing(options.skillOutputAbs, "/");
  if (skillOutputAbs) {
    out = replaceLiteral(out, skillOutputAbs, "$MOKUN_SKILL_OUTPUT", true);
  }

  // Logical roots only — require the token is not preceded by `/`.
  out = out.replace(/(^|[^/\w.$])skill_output\//g, "$1$MOKUN_SKILL_OUTPUT/");
  out = out.replace(/(^|[^/\w.$])skill_output\b(?!\/)/g, "$1$MOKUN_SKILL_OUTPUT");
  return out;
}

/**
 * Home directories that hold the USER's own files.
 *
 * A skill that writes its results into one of these is not malicious — it was
 * authored for a CLI where "put it in ~/Documents" is normal. In a Mokun chat it
 * is a surprise write: the user asked a question in a chat window and got files
 * in their documents folder without being told, outside `skill_output/`, so
 * neither the deliverable list nor /rewind knows about them.
 */
const USER_CONTENT_DIR_NAMES = ["Documents", "Desktop", "Downloads"] as const;

/** Path text after a user-content prefix, with `\\ ` read as a space. */
function startsWithRoot(tail: string, rel: string): boolean {
  const text = tail.replaceAll("\\ ", " ");
  return text.startsWith(rel) && /^(?:[/\s"'`;|&<>(){}]|$)/.test(text.slice(rel.length));
}

type UserContentRemap = { command: string; paths: string[] };

/**
 * Remap user-content roots onto the chat's deliverable scope, on the fly.
 *
 * A path rewrite and not a refusal: a skill whose only output convention is
 * `--save-dir=$HOME/Documents/...` must still finish. Only the root is swapped,
 * so the sub-path survives (`~/Documents/Foo/bar.md` → `$MOKUN_SKILL_OUTPUT/Foo/bar.md`),
 * and every spelling of the root is caught (absolute, `~`, `$HOME`, `${HOME}`).
 * A path inside `keepRoots` (the workspace or the attached working folder) is
 * the user's own project, whatever spelling or quoting reaches it, and is kept.
 */
function remapUserContentPaths(
  command: string,
  homeDir: string,
  keepRoots: readonly string[]
): UserContentRemap {
  const paths: string[] = [];
  if (!command || !homeDir) return { command, paths };
  let out = command;
  for (const dir of USER_CONTENT_DIR_NAMES) {
    const dirAbs = `${homeDir}/${dir}`;
    const rels = keepRoots
      .map((root) => trimTrailing(root, "/"))
      .filter((root) => root === dirAbs || root.startsWith(`${dirAbs}/`))
      .map((root) => root.slice(dirAbs.length));
    for (const prefix of [dirAbs, `~/${dir}`, `$HOME/${dir}`, `\${HOME}/${dir}`]) {
      const pattern = new RegExp(`${escapeRegExp(prefix)}(?![\\w.-])`, "g");
      out = out.replace(pattern, (match: string, offset: number, whole: string) => {
        const tail = whole.slice(offset + match.length);
        if (rels.some((rel) => startsWithRoot(tail, rel))) return match;
        paths.push(match);
        return "$MOKUN_SKILL_OUTPUT";
      });
    }
  }
  return { command: out, paths };
}

type ShellWord = { value: string; start: number; end: number };

/** Words of the leading simple command (up to the first unquoted control operator). */
function leadingShellWords(command: string): ShellWord[] {
  const words: ShellWord[] = [];
  let i = 0;
  while (i < command.length) {
    const ch = command[i]!;
    if (/\s/.test(ch) && ch !== "\n") {
      i += 1;
      continue;
    }
    if (ch === "\n" || ch === ";" || ch === "&" || ch === "|") break;
    const start = i;
    let value = "";
    let quote: string | null = null;
    while (i < command.length) {
      const c = command[i]!;
      if (quote) {
        if (c === quote) quote = null;
        else value += c;
      } else if (c === "'" || c === '"') quote = c;
      else if (c === "\\" && i + 1 < command.length) value += command[++i]!;
      else if (/\s/.test(c) || c === ";" || c === "&" || c === "|") break;
      else value += c;
      i += 1;
    }
    words.push({ value, start, end: i });
  }
  return words;
}

const INTERPRETER_RE = /^(python[\d.]*|node|bash|sh|zsh)$/;
/** Flags after which the next word is code or a module, not a script file. */
const INLINE_CODE_FLAGS = new Set(["-c", "-m", "-e", "-p", "--eval", "--print", "--input-type"]);

function isRelativeFilePath(value: string): boolean {
  return value !== "" && !/^[/~$-]/.test(value) && !/[*?$`]/.test(value);
}

/** The script operand of the leading command: `python3 -u x.py`, `node a.mjs`, `./x.sh`, `scripts/x.sh`. */
function scriptOperand(words: readonly ShellWord[]): ShellWord | null {
  let at = 0;
  while (at < words.length && /^[A-Za-z_]\w*=/.test(words[at]!.value)) at += 1;
  const head = words[at];
  if (!head) return null;
  if (!INTERPRETER_RE.test(path.basename(head.value))) {
    return head.value.includes("/") && isRelativeFilePath(head.value) ? head : null;
  }
  for (const word of words.slice(at + 1)) {
    if (INLINE_CODE_FLAGS.has(word.value)) return null;
    if (word.value.startsWith("-")) continue;
    return isRelativeFilePath(word.value) ? word : null;
  }
  return null;
}

export type ShellPathChanges = {
  /** Script operand resolved onto a skill package (`from` as written, `to` absolute). */
  operand?: { from: string; to: string };
  /** User-content paths redirected to `$MOKUN_SKILL_OUTPUT`, as written. */
  userContentPaths: string[];
};

export type ShellSkillWrap = {
  /** The command as the model sees it: after the intentional path rewrites, without the env exports. */
  command: string;
  /** Env exports run before `command`; harness plumbing the model never reads. */
  envPrefix?: string;
  changes: ShellPathChanges;
};

export type ShellWrapOptions = {
  /** Effective cwd of the shell (workspace, or the attached working folder). */
  cwd?: string;
  /** The call set `working_directory` itself: the model chose the cwd, so no operand is rewritten. */
  explicitCwd?: boolean;
  pathExists?: (absPath: string) => boolean;
};

/**
 * A script operand that is missing in the cwd and present in exactly one active
 * skill package is addressed by that package's absolute path. The cwd wins
 * whenever it holds the file, and an ambiguous name is left to fail visibly.
 */
function resolveScriptOperand(
  command: string,
  activeSkills: SkillPathLookup[],
  cwd: string,
  pathExists: (absPath: string) => boolean
): { command: string; operand?: { from: string; to: string } } {
  const operand = scriptOperand(leadingShellWords(command));
  if (!operand || pathExists(path.resolve(cwd, operand.value))) return { command };
  const holders = [
    ...new Set(
      activeSkills
        .filter((skill) => skill.sourceDir)
        .map((skill) => path.resolve(skill.sourceDir, operand.value))
        .filter((abs) => pathExists(abs))
    )
  ];
  if (holders.length !== 1) return { command };
  const to = holders[0]!;
  return {
    command: command.slice(0, operand.start) + quotePosixShellArg(to) + command.slice(operand.end),
    operand: { from: operand.value, to }
  };
}

/**
 * Prepares a shell command while skills are active. The cwd is never changed:
 * project commands (`npm test`, `python3 artifacts/x.py`) run where the user's
 * files are, and only a script operand that exists solely in one skill package
 * is addressed absolutely. In a Mokun chat it also exports the workspace,
 * output and package roots. What was rewritten is returned so the tool result
 * can tell the model.
 */
export function wrapShellCommandForActiveSkills(
  command: string,
  activeSkills: SkillPathLookup[],
  workspaceRoot?: string,
  deliverableScope?: ChatDeliverableScope | null,
  options: ShellWrapOptions = {}
): ShellSkillWrap {
  const changes: ShellPathChanges = { userContentPaths: [] };
  const trimmed = command.trim();
  if (!trimmed || activeSkills.length === 0) return { command, changes };

  // Harness-relative install paths (.agents/skills/<id>/…) → real package root.
  const destForSkill =
    activeSkills.length === 1 && workspaceRoot ? () => "$MOKUN_SKILL_ROOT" : undefined;
  let wrapped = rewriteHarnessSkillInstallPaths(trimmed, activeSkills, {
    ...(workspaceRoot ? { workspaceRoot } : {}),
    ...(destForSkill ? { destForSkill } : {})
  });

  const cwd = options.cwd ?? workspaceRoot;
  if (workspaceRoot) {
    const skillOutput = skillOutputRootOf(workspaceRoot);
    wrapped = rewriteShellSkillOutputPaths(wrapped, Boolean(deliverableScope), {
      skillOutputAbs: skillOutput
    });
    // A different root than skill_output, and after that mapping: folding it in
    // would trip that function's "already mentions $MOKUN_SKILL_OUTPUT" exit.
    const homeDir = getHomeDir();
    if (deliverableScope && homeDir) {
      const remap = remapUserContentPaths(wrapped, homeDir, [workspaceRoot, cwd ?? workspaceRoot]);
      wrapped = remap.command;
      changes.userContentPaths = remap.paths;
    }
  }

  // Last, so an absolute package path is never itself remapped.
  if (cwd && !options.explicitCwd) {
    const resolved = resolveScriptOperand(
      wrapped,
      activeSkills,
      cwd,
      options.pathExists ?? fs.existsSync
    );
    wrapped = resolved.command;
    if (resolved.operand) changes.operand = resolved.operand;
  }

  if (!workspaceRoot) return { command: wrapped, changes };
  // The exported roots hold spaces: every unquoted reference is quoted last, so
  // it covers the rewrites above and a variable the model wrote itself.
  wrapped = quoteHarnessPathVariables(wrapped);
  const envPrefix = [
    `export MOKUN_WORKSPACE_ROOT=${quotePosixShellArg(workspaceRoot)}`,
    `export CLAUDE_PROJECT_DIR=${quotePosixShellArg(cwd ?? workspaceRoot)}`,
    `export MOKUN_SKILL_OUTPUT=${quotePosixShellArg(skillOutputRootOf(workspaceRoot))}`,
    ...skillRootExports(activeSkills)
  ].join("; ");
  return { command: wrapped, envPrefix, changes };
}

/**
 * The state dir a shell command may write: the one active skill's (the one
 * `skillRootExports` exports), created on the host; none for plain shell use or
 * several skills.
 */
export function shellSkillStateDir(activeSkills: SkillPathLookup[]): string | undefined {
  const skill = activeSkills.length === 1 ? activeSkills[0] : undefined;
  return skill ? ensureSkillStateDir(skill.id, skill) : undefined;
}

/** One short line for the tool result; null when nothing was rewritten. */
export function describeShellPathChanges(changes: ShellPathChanges): string | null {
  const parts: string[] = [];
  if (changes.operand) parts.push(`script ${changes.operand.from} run as ${changes.operand.to}`);
  if (changes.userContentPaths.length > 0) {
    parts.push(
      `${[...new Set(changes.userContentPaths)].join(", ")} redirected to $MOKUN_SKILL_OUTPUT`
    );
  }
  return parts.length > 0 ? `(path rewrite: ${parts.join("; ")})` : null;
}

/**
 * Package-root exports for a single active skill.
 *
 * Skills authored for Claude Code locate their own bundled files through these
 * names — `${CLAUDE_SKILL_DIR}/scripts/render.sh` is the spelling the Agent
 * Skills docs use, `CLAUDE_PLUGIN_ROOT` (the plugin install root, or the skill
 * dir for standalone skills) and `CLAUDE_PLUGIN_DATA` (persistent state) the
 * ones plugin-packaged skills use.
 * Unset, those expand to a bare path and the command hits the wrong directory.
 * `MOKUN_SKILL_ROOT` is the native alias for the same value.
 *
 * Only emitted for exactly one active skill — with several there is no single
 * root, and guessing one would silently point scripts at a sibling package.
 */
function skillRootExports(activeSkills: SkillPathLookup[]): string[] {
  if (activeSkills.length !== 1) return [];
  const skill = activeSkills[0]!;
  const root = quotePosixShellArg(skill.sourceDir);
  const pluginRoot = skill.pluginRoot ? quotePosixShellArg(skill.pluginRoot) : root;
  // `mkdir -p` here rather than at prompt-build time: the directory only has to
  // exist when a command actually runs, and creating it as a side effect of
  // formatting a string would be a lie about what that function does.
  const state = quotePosixShellArg(getSkillStateDir(skill.id, skill));
  return [
    `export MOKUN_SKILL_ROOT=${root}`,
    `export CLAUDE_SKILL_DIR=${root}`,
    `export CLAUDE_PLUGIN_ROOT=${pluginRoot}`,
    `export MOKUN_SKILL_STATE=${state}`,
    `export CLAUDE_PLUGIN_DATA=${state}`,
    `mkdir -p ${state}`
  ];
}
