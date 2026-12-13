/**
 * Text redaction for the diagnostics bundle. Secret shapes belong to
 * `ReplayRedactor` (one list for traces, backups and sessions); this adds what a
 * log file carries beyond them: credential headers, e-mail addresses and
 * account names in home-folder paths.
 */
import { ReplayRedactor } from "../replay/redaction.js";
import { escapeRegExp } from "../utils/literal-string.js";

const CREDENTIAL_HEADER =
  /\b((?:proxy-)?authorization|(?:set-)?cookie|x-api-key)(["']?\s*[:=]\s*["']?)(?!<SECRET_)[^\r\n"]+/gi;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
const POSIX_ACCOUNT_HOME = /(?<![A-Za-z0-9_.-])\/(Users|home)\/(?!<user>)[^/\s"'\\:]+/g;
const WINDOWS_ACCOUNT_HOME = /\b([A-Za-z]:[\\/]+Users[\\/]+)(?!<user>)[^\\/\s"']+/g;

export interface DiagnosticRedactionOptions {
  homeDir: string;
  /** Share one across a bundle so equal secrets keep equal `<SECRET_n>` handles. */
  redactor?: ReplayRedactor;
}

/** The home folder as it appears raw and JSON-escaped, longest spelling first. */
function homeDirSpellings(homeDir: string): string[] {
  const trimmed = homeDir.replace(/[\\/]+$/, "");
  if (trimmed === "") return [];
  return [...new Set([trimmed.replace(/\\/g, "\\\\"), trimmed])];
}

function redactHomeDir(text: string, homeDir: string): string {
  let output = text;
  for (const spelling of homeDirSpellings(homeDir)) {
    output = output.replace(
      new RegExp(`${escapeRegExp(spelling)}(?=$|[/\\\\\\s"'):,;\\]}])`, "g"),
      "~"
    );
  }
  return output.replace(POSIX_ACCOUNT_HOME, "/$1/<user>").replace(WINDOWS_ACCOUNT_HOME, "$1<user>");
}

export function redactDiagnosticText(text: string, options: DiagnosticRedactionOptions): string {
  const redactor = options.redactor ?? new ReplayRedactor();
  const withoutSecrets = redactor.redact(text);
  const withoutHeaders = withoutSecrets.replace(
    CREDENTIAL_HEADER,
    (_match, name: string, separator: string) => `${name}${separator}<REDACTED>`
  );
  return redactHomeDir(withoutHeaders.replace(EMAIL, "<email>"), options.homeDir);
}
