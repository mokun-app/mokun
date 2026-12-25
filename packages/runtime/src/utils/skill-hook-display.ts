/**
 * What a skill hook command must look like for the user to have seen it.
 *
 * Consent may only cover what the consent question showed verbatim. The
 * question renders runnable commands whole, inside Markdown code fences
 * (Swift parses the question as Markdown; Tauri shows it as plain text), so a
 * runnable command is an ALLOWLIST, not a blocklist of known-bad characters
 * (blank-looking Unicode — U+2800, U+3164, U+FFA0, U+1160, variation
 * selectors, tag characters, … — kept slipping past every list):
 *  - printable ASCII only (U+0020–U+007E): no tabs, line breaks, control,
 *    invisible, bidi or look-alike characters;
 *  - no run of 3+ spaces (pushes a tail out of view);
 *  - no code fence (breaks out of the block) and no leading `[^` (the Mac
 *    Markdown renderer treats it as a footnote definition even inside fences);
 *  - at most `SKILL_HOOK_COMMAND_MAX_CHARS` characters — a line a question
 *    dialog shows without horizontal truncation. The clients wrap question code
 *    blocks, but the cap stays conservative so a narrow window still shows the
 *    whole command in a few lines.
 * `planSkillHooks` marks everything else unsupported; the question lists such
 * entries, escaped and shortened, as never run.
 */

// @provenance design a hook command longer than this is not shown whole in the consent question
export const SKILL_HOOK_COMMAND_MAX_CHARS = 200;

const PRINTABLE_ASCII_RE = /^[\x20-\x7e]*$/;
const SPACE_RUN_RE = / {3,}/;
const FENCE = "```";
/** Markdown prefixes a renderer interprets even inside a fenced block. */
const MARKDOWN_SIGNIFICANT_PREFIXES = ["[^"] as const;

/** Why the consent dialog could not show `command` verbatim, or undefined when it can. */
export function hookCommandDisplayProblem(command: string): string | undefined {
  if (!PRINTABLE_ASCII_RE.test(command)) {
    return "it contains characters other than printable ASCII (line breaks, tabs, invisible or look-alike characters), so Mokun cannot show it exactly";
  }
  if (command.length > SKILL_HOOK_COMMAND_MAX_CHARS) {
    return `it is longer than ${SKILL_HOOK_COMMAND_MAX_CHARS} characters`;
  }
  if (SPACE_RUN_RE.test(command)) return "it contains a run of blank space";
  if (command.includes(FENCE)) return "it contains a Markdown code fence";
  if (MARKDOWN_SIGNIFICANT_PREFIXES.some((prefix) => command.startsWith(prefix))) {
    return "it starts with Markdown footnote syntax (`[^`), which a dialog would not show as typed";
  }
  return undefined;
}

/**
 * Characters `displayInline` escapes: controls, format / invisible and
 * default-ignorable characters, private-use and unassigned code points, line
 * and paragraph separators, and every blank-looking space except U+0020.
 */
const ESCAPED_CHAR_RE =
  /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]|(?! )\p{Zs}/u;
const SPACE_RUNS_RE = / {3,}/g;

/**
 * One-line, lossy display of untrusted text that never runs (unsupported
 * entries, skill ids, paths, matchers): invisible and blank-looking characters
 * escaped, backticks neutralized, runs of spaces counted, shortened to
 * `maxChars` (pass `Infinity` for text that must never be cut).
 */
export function displayInline(text: string, maxChars: number): string {
  let out = "";
  for (const ch of text) {
    if (ESCAPED_CHAR_RE.test(ch)) {
      const code = ch.codePointAt(0)!;
      out += ch === "\n" ? "\\n" : `\\u{${code.toString(16)}}`;
    } else {
      out += ch === "`" ? "'" : ch;
    }
  }
  out = out.replace(SPACE_RUNS_RE, (run) => ` [${run.length} spaces] `);
  return out.length > maxChars ? `${out.slice(0, maxChars)}…` : out;
}

/** `displayInline` as Markdown inline code (backticks are already neutralized). */
export function displayCode(text: string, maxChars = Infinity): string {
  return `\`${displayInline(text, maxChars)}\``;
}
