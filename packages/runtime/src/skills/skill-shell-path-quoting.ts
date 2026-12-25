import { parseShell, type ShellWord } from "../sandbox/shell/shell-parse.js";

/**
 * The variables the shell wrapper exports for the chat's own folders. Their
 * values are absolute paths under the app-support folder, which holds spaces
 * (`Application Support`, `Chat Workspace`), so an unquoted `$MOKUN_SKILL_OUTPUT/x`
 * is split into several words and `mkdir -p` creates `Support/mokun/Chat/` and
 * `Workspace/chats/<id>/…` inside the chat folder.
 */
export const HARNESS_PATH_VARIABLES = [
  "MOKUN_WORKSPACE_ROOT",
  "CLAUDE_PROJECT_DIR",
  "MOKUN_SKILL_OUTPUT",
  "MOKUN_SKILL_ROOT",
  "CLAUDE_SKILL_DIR",
  "CLAUDE_PLUGIN_ROOT",
  "MOKUN_SKILL_STATE",
  "CLAUDE_PLUGIN_DATA"
] as const;

const NAMES = HARNESS_PATH_VARIABLES.join("|");
/** `${NAME}` or `$NAME` not continued by a name character. */
const VARIABLE_AT = new RegExp(`^\\$(?:\\{(?:${NAMES})\\}|(?:${NAMES})(?![A-Za-z0-9_]))`);

/** Roles whose word the shell splits on spaces after expansion (a redirect target is ambiguous instead). */
const SPLITTING_ROLES = new Set<ShellWord["role"]>(["arg", "name", "target"]);

/**
 * Quote one word's source text: every unquoted harness-variable reference
 * becomes `"$NAME"`; text inside quotes is left alone. A word the walk cannot
 * follow safely (command substitution, backtick, ANSI-C string) is returned as
 * written.
 */
function quoteWordVariables(word: string): string {
  let out = "";
  let quote: "" | "'" | '"' = "";
  for (let i = 0; i < word.length;) {
    const ch = word[i]!;
    if (quote === "'") {
      if (ch === "'") quote = "";
      out += ch;
      i += 1;
    } else if (ch === "\\") {
      out += word.slice(i, i + 2);
      i += 2;
    } else if (quote === '"') {
      if (ch === '"') quote = "";
      else if (ch === "`" || word.startsWith("$(", i)) return word;
      out += ch;
      i += 1;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      out += ch;
      i += 1;
    } else if (ch === "`" || word.startsWith("$(", i) || word.startsWith("$'", i)) {
      return word;
    } else {
      const hit = ch === "$" ? VARIABLE_AT.exec(word.slice(i)) : null;
      if (hit) {
        out += `"${hit[0]}"`;
        i += hit[0].length;
      } else {
        out += ch;
        i += 1;
      }
    }
  }
  return out;
}

/**
 * Quote the harness path variables a command spells without quotes, whether the
 * harness rewrote a `skill_output/…` path into one or the model wrote it. The
 * words and their offsets come from the one shell reader; text it rejects is
 * returned unchanged.
 */
export function quoteHarnessPathVariables(command: string): string {
  if (!command.includes("$")) return command;
  const parse = parseShell(command);
  if (!parse.ok) return command;
  let out = "";
  let at = 0;
  for (const word of parse.words) {
    if (!SPLITTING_ROLES.has(word.role) || word.start < at) continue;
    const written = command.slice(word.start, word.end);
    const quoted = quoteWordVariables(written);
    if (quoted === written) continue;
    out += command.slice(at, word.start) + quoted;
    at = word.end;
  }
  return out + command.slice(at);
}
