/**
 * Text of a shell command that only labels a local git object: the author /
 * committer identity and a commit or tag message. Git stores these, it never
 * runs or sends them, so reusing words of a log, a page or a tool result there
 * is not an instruction replay. `shellTextToJudge` blanks them before the
 * provenance checks read the command; everything else (operands, URLs, any
 * value with a substitution) is judged as before.
 */

const GIT_IDENTITY_VALUE = String.raw`(?:"[^"$\`\\]*"|'[^']*'|[^\s"'\`$;&|<>()\\]+)`;
const GIT_IDENTITY_ENV_RE = new RegExp(
  String.raw`\bGIT_(?:AUTHOR|COMMITTER)_(?:NAME|EMAIL|DATE)=${GIT_IDENTITY_VALUE}`,
  "g"
);
const GIT_IDENTITY_CONFIG_RE = new RegExp(
  String.raw`(\s-c\s+user\.(?:name|email)=)${GIT_IDENTITY_VALUE}`,
  "g"
);
const GIT_LABELLING_CALL_RE = /\bgit\b[^\n;&|]*?\b(?:commit|tag)\b/g;
const INLINE_MESSAGE_RE = /(\s(?:-m|--message(?:=|\s))\s*)(?:"[^"`$\\]*"|'[^']*')/g;
const HEREDOC_MESSAGE_RE =
  /(\bgit\b[^\n]*?\b(?:commit|tag)\b[^\n]*?(?:-F|--file)\s*=?\s*-(?![\w.-])[^\n]*?<<-?\s*)(['"]?)(\w+)\2([^\n]*\n)([\s\S]*?\n)([ \t]*\3[ \t]*(?:\n|$))/g;

/** End of the git call on its line: the first `&&`, `||`, `;` or `|` outside quotes. */
function callEnd(line: string, from: number): number {
  let quote = "";
  for (let i = from; i < line.length; i += 1) {
    const ch = line[i]!;
    if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === ";" || ch === "|" || (ch === "&" && line[i + 1] === "&")) return i;
  }
  return line.length;
}

function withoutInlineMessages(line: string): string {
  let out = "";
  let at = 0;
  for (const match of line.matchAll(GIT_LABELLING_CALL_RE)) {
    if (match.index < at) continue;
    const start = match.index + match[0].length;
    const end = callEnd(line, start);
    out += line.slice(at, start) + line.slice(start, end).replace(INLINE_MESSAGE_RE, '$1""');
    at = end;
  }
  return out + line.slice(at);
}

function withoutHeredocMessage(command: string): string {
  return command.replace(
    HEREDOC_MESSAGE_RE,
    (whole, head: string, quote: string, tag: string, rest: string, body: string, end: string) =>
      quote === "" && /`|\$\(/.test(body) ? whole : `${head}${quote}${tag}${quote}${rest}${end}`
  );
}

/** The command with git identity values and commit / tag messages blanked. */
export function shellTextToJudge(command: string): string {
  const labelled = command
    .replace(GIT_IDENTITY_ENV_RE, "GIT_IDENTITY=")
    .replace(GIT_IDENTITY_CONFIG_RE, "$1x");
  return withoutHeredocMessage(
    labelled
      .split("\n")
      .map((line) => withoutInlineMessages(line))
      .join("\n")
  );
}
