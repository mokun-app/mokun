/**
 * Does a shell segment that NAMES a credential file ever put its content in
 * front of the model? Flagging every mention (`cp .env.example .env`,
 * `ls docs/credentials`, `docker compose --env-file .env up`) taught the
 * dialog's reader that the warning means nothing. A mention is harmless only
 * when the shell structure proves the content is neither read nor printed;
 * anything unclassified stays flagged.
 */

import {
  CREDENTIAL_DOTENV_NAME,
  CREDENTIAL_FILE_NAMES,
  CREDENTIAL_TEMPLATE_SUFFIXES
} from "../../utils/redaction.js";
import {
  segmentCommandWord,
  segmentContainsNestedShellExecution
} from "../../sandbox/shell/shell-command-segments.js";
import { escapeRegExp } from "../../utils/literal-string.js";
import { hasInlineCodeFlag, shellWords, type ShellWord } from "../../sandbox/shell/shell-words.js";

/** The names `utils/redaction.ts` owns, as a command-text pattern (key extensions have their own pattern in the safety plane). */
const CREDENTIAL_NAME = `(?:${[
  `${escapeRegExp(CREDENTIAL_DOTENV_NAME)}(?:\\.\\w+)?`,
  ...CREDENTIAL_FILE_NAMES.map(escapeRegExp)
].join("|")})`;

/** A credential name delimited by anything that cannot extend a file name. */
export const CREDENTIAL_NAME_RE = new RegExp(
  String.raw`(^|[^\w.-])${CREDENTIAL_NAME}(?![\w.-])`,
  "i"
);

const TEMPLATE_SUFFIX_RE = new RegExp(`\\.(?:${CREDENTIAL_TEMPLATE_SUFFIXES.join("|")})$`, "i");

/** Commands that report on a file without emitting its content. */
const METADATA_COMMANDS = new Set(["ls", "stat", "test", "[", "file", "du", "chmod"]);

/** Commands whose last operand is written, never read. */
const DESTINATION_COMMANDS = new Set(["cp", "mv", "ln"]);

/** Commands that emit or forward their arguments, so an `--env-file` value reaches the output. */
const PRINTING_COMMANDS = new Set([
  "cat",
  "grep",
  "egrep",
  "rg",
  "head",
  "tail",
  "base64",
  "less",
  "more",
  "sed",
  "awk",
  "xxd",
  "od",
  "strings",
  "nl",
  "tac",
  "bat",
  "source",
  ".",
  "echo",
  "printf",
  "curl",
  "wget",
  "tee",
  "xargs",
  "cut",
  "sort",
  "uniq",
  "diff",
  "cmp",
  "wc"
]);

const ENV_FILE_FLAG_RE = /^--(?:env|dotenv)[-_]?file$/i;
const REDIRECT_OUT_RE = /^(?:>>?|>\|)$/;

function isCredentialWord(word: ShellWord): boolean {
  return CREDENTIAL_NAME_RE.test(word.text);
}

function isRedirectTarget(words: readonly ShellWord[], index: number): boolean {
  const word = words[index]!;
  return word.text.startsWith(">") || REDIRECT_OUT_RE.test(words[index - 1]?.text ?? "");
}

/** Operands after the command word: flags and redirect operators/targets dropped. */
function operandsOf(words: readonly ShellWord[], command: string): ShellWord[] {
  const at = words.findIndex(
    (word) => (word.text.split("/").pop() ?? word.text).toLowerCase() === command
  );
  const operands: ShellWord[] = [];
  let flagsEnded = false;
  for (let i = at + 1; i < words.length; i += 1) {
    const word = words[i]!;
    if (isRedirectTarget(words, i) || REDIRECT_OUT_RE.test(word.text)) continue;
    if (!flagsEnded && word.text === "--") flagsEnded = true;
    else if (flagsEnded || !word.text.startsWith("-")) operands.push(word);
  }
  return operands;
}

function hasTargetDirectoryFlag(words: readonly ShellWord[]): boolean {
  return words.some(
    (word) => word.text.startsWith("--target-directory") || /^-[A-Za-z]*t/.test(word.text)
  );
}

/** True when the segment only inspects metadata (`git check-ignore` included). */
function inspectsMetadata(command: string, operands: readonly ShellWord[]): boolean {
  if (METADATA_COMMANDS.has(command)) return true;
  return command === "git" && operands[0]?.text === "check-ignore";
}

/**
 * True when every credential name in the segment is proven harmless: a
 * template file, a metadata-only inspection, the destination of a copy / link /
 * touch, a redirect target, or the value of an `--env-file` flag handed to a
 * program. `piped` (the command had a pipeline) fails closed, and so does a
 * substitution or inline code, which can read the file whatever the outer
 * command is (`ls "$(cat .env)"`, `node --env-file=.env -e …`).
 */
export function credentialUseIsHarmless(segment: string, piped: boolean): boolean {
  if (piped || segmentContainsNestedShellExecution(segment)) return false;
  const words = shellWords(segment);
  const command = segmentCommandWord(words.map((word) => word.text).join(" "));
  if (hasInlineCodeFlag(command, segment)) return false;
  const operands = operandsOf(words, command);
  const destination = DESTINATION_COMMANDS.has(command) && !hasTargetDirectoryFlag(words);
  const metadata = inspectsMetadata(command, operands);
  return words.every((word, index) => {
    if (!isCredentialWord(word)) return true;
    const basename = word.text.split("/").pop() ?? word.text;
    if (TEMPLATE_SUFFIX_RE.test(basename)) return true;
    if (metadata || isRedirectTarget(words, index)) return true;
    if (command === "touch" && operands.includes(word)) return true;
    if (destination && operands.length >= 2 && operands.at(-1) === word) return true;
    const flag = ENV_FILE_FLAG_RE.test(words[index - 1]?.text ?? "");
    const inline = /^--(?:env|dotenv)[-_]?file=/i.test(word.text);
    return (flag || inline) && !PRINTING_COMMANDS.has(command);
  });
}
