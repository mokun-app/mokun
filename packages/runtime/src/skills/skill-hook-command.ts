/**
 * Path placeholders in a skill hook COMMAND, inserted shell-safely.
 *
 * Claude Code rewrites `${CLAUDE_SKILL_DIR}` / `${CLAUDE_PLUGIN_ROOT}` /
 * `${CLAUDE_PLUGIN_DATA}` / `${CLAUDE_PROJECT_DIR}` (and the bare `$NAME`
 * spellings) in hook commands. Inserting a path as plain text made any path
 * with a space (`~/Library/Application Support/…`, a project folder named
 * `My App`) split into several words: `${CLAUDE_SKILL_DIR}/scripts/check.sh`
 * exited 127 and a guard hook silently stopped guarding.
 *
 * The command runs through `/bin/sh -c`, so each placeholder is inserted for
 * the quoting context it sits in, found by scanning the prefix:
 *  - unquoted            → `"<value escaped for double quotes>"`;
 *  - inside `"…"`         → the escaped value (`\` `"` `$` and backtick escaped);
 *  - inside `'…'`         → the value as is, which must not contain `'`.
 * A placeholder after a construct this scanner does not model — command
 * substitution (`$(`, backticks), `$'…'` / `$"…"` quoting, a `${…}` expansion
 * with operators, a heredoc — cannot be placed safely, and a value with a
 * control character never can: such a command is UNSUPPORTED and never runs
 * (`planSkillHooks`). Everything before the first such construct is exact.
 *
 * Harness install paths (`.claude/skills/<id>/…`, `.agents/skills/<id>/…`) are
 * rewritten onto the package through the same insertion, via
 * `rewriteHarnessSkillInstallPaths` → `${CLAUDE_SKILL_DIR}`.
 */

import { rewriteHarnessSkillInstallPaths } from "./skill-path-resolve.js";

export const SKILL_HOOK_PATH_PLACEHOLDERS = [
  "CLAUDE_SKILL_DIR",
  "CLAUDE_PLUGIN_ROOT",
  "CLAUDE_PLUGIN_DATA",
  "CLAUDE_PROJECT_DIR"
] as const;

export type SkillHookPathPlaceholder = (typeof SKILL_HOOK_PATH_PLACEHOLDERS)[number];
export type SkillHookPathValues = Record<SkillHookPathPlaceholder, string>;

export type SkillHookCommandResolution =
  | { ok: true; command: string }
  | { ok: false; reason: string };

type QuoteContext = "unquoted" | "double" | "single";

const NAMES = SKILL_HOOK_PATH_PLACEHOLDERS.join("|");
/** `${NAME}` or `$NAME` not followed by another identifier character. */
const PLACEHOLDER_RE = new RegExp(`\\$(?:\\{(${NAMES})\\}|(${NAMES})(?![A-Za-z0-9_]))`, "y");
/** `${NAME}` with no operator — a plain expansion that does not change quoting. */
const SIMPLE_BRACE_RE = /\$\{[A-Za-z_][A-Za-z0-9_]*\}/y;
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u;
/** Characters `"…"` still interprets. */
const DOUBLE_QUOTE_SPECIAL_RE = /[\\"$`]/g;

/** The construct at `i` (outside single quotes) whose quoting this scanner does not model. */
function unmodelledConstruct(
  command: string,
  i: number,
  context: QuoteContext
): string | undefined {
  const ch = command[i];
  const next = command[i + 1];
  if (ch === "`") return "command substitution (backticks)";
  if (ch === "$" && next === "(") return "command substitution `$(…)`";
  if (ch === "$" && next === "{") {
    SIMPLE_BRACE_RE.lastIndex = i;
    return SIMPLE_BRACE_RE.test(command) ? undefined : "a `${…}` expansion with operators";
  }
  if (context === "unquoted" && ch === "$" && (next === "'" || next === '"')) {
    return "`$'…'` / `$\"…\"` quoting";
  }
  if (context === "unquoted" && ch === "<" && next === "<") return "a heredoc";
  return undefined;
}

function insertValue(
  name: string,
  value: string,
  context: QuoteContext
): SkillHookCommandResolution {
  if (!value) return { ok: false, reason: `\`$${name}\` has no value here` };
  if (CONTROL_RE.test(value)) {
    return { ok: false, reason: `the path for \`$${name}\` contains a control character` };
  }
  if (context === "single") {
    return value.includes("'")
      ? { ok: false, reason: `\`$${name}\` sits inside '…' and its path contains a quote` }
      : { ok: true, command: value };
  }
  const escaped = value.replace(DOUBLE_QUOTE_SPECIAL_RE, (c) => `\\${c}`);
  return { ok: true, command: context === "double" ? escaped : `"${escaped}"` };
}

/** Substitute the path placeholders of an already-rewritten command, quote-aware. */
function substituteQuoted(
  command: string,
  values: SkillHookPathValues
): SkillHookCommandResolution {
  let out = "";
  let context: QuoteContext = "unquoted";
  /** First construct whose quoting is not modelled; placeholders after it are refused. */
  let opaque: string | undefined;
  let i = 0;
  while (i < command.length) {
    PLACEHOLDER_RE.lastIndex = i;
    const placeholder = PLACEHOLDER_RE.exec(command);
    if (placeholder) {
      const name = (placeholder[1] ?? placeholder[2]) as SkillHookPathPlaceholder;
      if (opaque) {
        return {
          ok: false,
          reason: `\`$${name}\` follows ${opaque}, so Mokun cannot quote its path safely`
        };
      }
      const inserted = insertValue(name, values[name], context);
      if (!inserted.ok) return inserted;
      out += inserted.command;
      i += placeholder[0].length;
      continue;
    }
    const ch = command[i]!;
    if (context !== "single") opaque ??= unmodelledConstruct(command, i, context);
    if (context === "single") {
      if (ch === "'") context = "unquoted";
    } else if (ch === "\\") {
      // Unquoted: escapes any character; inside "…" only the special ones —
      // either way the next character is literal and never starts a placeholder.
      out += command.slice(i, i + 2);
      i += 2;
      continue;
    } else if (context === "unquoted" && ch === "'") {
      context = "single";
    } else if (ch === '"') {
      context = context === "double" ? "unquoted" : "double";
    }
    out += ch;
    i += 1;
  }
  return { ok: true, command: out };
}

/**
 * The command a skill hook entry actually runs: harness install paths and path
 * placeholders resolved to `values`, each inserted for its quoting context.
 */
export function resolveSkillHookCommand(
  command: string,
  values: SkillHookPathValues,
  harness?: { skillId: string; projectDir: string }
): SkillHookCommandResolution {
  const rewritten = harness
    ? rewriteHarnessSkillInstallPaths(
        command,
        [{ id: harness.skillId, sourceDir: "${CLAUDE_SKILL_DIR}" }],
        harness.projectDir ? { workspaceRoot: harness.projectDir } : {}
      )
    : command;
  return substituteQuoted(rewritten, values);
}
