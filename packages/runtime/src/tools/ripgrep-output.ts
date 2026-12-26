/**
 * What an `rg` run's output and failure look like to the model: match lines,
 * the total-match cut, and the reason a search stopped early.
 */

export type RgSearchMode = "content" | "files" | "count";

export const RG_PRIOR_MS = 10_000; // @provenance prior

export const RG_MAX_BUFFER = 2 * 1024 * 1024; // @provenance cap

/**
 * Cap: rg's diagnostic for one bad pattern is a few lines; this bounds a stderr flood.
 * @provenance cap
 */
const RG_STDERR_CAP = 800;
const RG_REGEX_ERROR = /regex parse error|regex syntax error|error parsing regex/i;
const REGEX_HINT =
  "Hint: escape a literal ( ) [ ] { } with a backslash to keep the regex and its | alternatives, or pass regex:false to match the whole query as plain text (| included).";
const NARROW_HINT = "narrow path, add include/exclude globs or use a more specific query";

/**
 * Content mode runs rg with `--null`: the file name ends in a NUL byte, so the
 * line number after it is unambiguous whatever the name holds (digits and hyphens included).
 * A single-file scope prints no name, hence the optional group.
 */
const RG_CONTENT_LINE = /^(?:([^\0]*)\0)?(\d+)([:-])/;

/** A match line (`path\0N:text`) as opposed to context (`path\0N-text`) or a `--` separator. */
export function isRgMatchLine(line: string): boolean {
  const parsed = RG_CONTENT_LINE.exec(line);
  return parsed !== null && parsed[3] === ":";
}

/**
 * Keep the first `max` matches of rg content output in total (`--max-count`
 * is per file). Context lines and `--` separators of kept matches stay.
 */
export function capTotalMatches(output: string, max: number): { text: string; capped: boolean } {
  const out: string[] = [];
  let matches = 0;
  let capped = false;
  for (const line of output.split("\n")) {
    if (isRgMatchLine(line)) {
      if (matches >= max) {
        capped = true;
        break;
      }
      matches += 1;
    }
    out.push(line);
  }
  // Drop trailing context / separators that belonged to the cut match group.
  while (capped && out.length > 0 && !isRgMatchLine(out[out.length - 1]!)) out.pop();
  return { text: out.join("\n"), capped };
}

/**
 * The model-visible spelling: `path:N:text` for a match, `path-N-text` for the
 * context line that opens a group, `N-text` for the rest of its context. A
 * context group never spans two files, so the path printed above or below a
 * line names its file; every match line keeps its own path for the consumers
 * that count and cite `path:N:` lines.
 */
function renderContentLines(text: string): string {
  let groupFile: string | undefined;
  return text
    .split("\n")
    .map((line) => {
      if (line === "--") groupFile = undefined;
      return line.replace(
        RG_CONTENT_LINE,
        (_all, file: string | undefined, no: string, sep: string) => {
          if (file === undefined) return `${no}${sep}`;
          const named = sep === ":" || file !== groupFile;
          groupFile = file;
          return named ? `${file}${sep}${no}${sep}` : `${no}${sep}`;
        }
      );
    })
    .join("\n");
}

function capContent(output: string, maxMatches: number): string {
  const capped = capTotalMatches(output, maxMatches);
  const text = renderContentLines(capped.text);
  return capped.capped
    ? `${text}\n(stopped at ${maxMatches} matches in total — narrow the query or path, or raise max_matches)`
    : text;
}

export interface RgExecError {
  /** Exit code, a `ERR_*` / `ENOENT` string, or `null` when a signal ended the process. */
  code?: number | string | null;
  signal?: string | null;
  killed?: boolean;
  stdout?: string;
  stderr?: string;
}

/**
 * `files` / `count` lists have no per-file cap to lean on, so `max_matches`
 * (a total, as the tool documents) cuts them. The note is a bracketed line,
 * which the hit counters skip.
 */
export function shapeRgOutput(stdout: string, mode: RgSearchMode, maxMatches: number): string {
  const text = stdout.trim();
  if (!text) return "(no matches)";
  if (mode === "content") return capContent(text, maxMatches);
  const lines = text.split("\n");
  if (lines.length <= maxMatches) return text;
  const shown = lines.slice(0, maxMatches).join("\n");
  return `${shown}\n[showing ${maxMatches} of ${lines.length} files — ${NARROW_HINT}, or raise max_matches]`;
}

/** Why rg stopped without a clean exit, in words the model can act on; `null` for exit code 1 (no matches). */
export function rgFailureReason(err: RgExecError, cut: string): string | null {
  if (err.code === 1) return null;
  if (err.killed) return `timed out (${cut}) — ${NARROW_HINT}`;
  if (err.signal)
    return `rg was stopped by ${err.signal} before it finished — retry, or ${NARROW_HINT}`;
  if (err.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
    return `output exceeded ${RG_MAX_BUFFER / (1024 * 1024)} MB — ${NARROW_HINT}`;
  }
  // A malformed pattern is the model's mistake to fix: rg's whole diagnostic (the cause sits on
  // the lines after the headline) beats a bare exit code.
  const stderr = err.stderr?.trim();
  if (stderr) {
    const lines = stderr
      .split("\n")
      .map((line) => line.trimEnd())
      .filter((line) => line.trim());
    const text = lines.join("\n").slice(0, RG_STDERR_CAP);
    return RG_REGEX_ERROR.test(stderr) ? `${text}\n${REGEX_HINT}` : text;
  }
  return typeof err.code === "number"
    ? `rg exited with code ${err.code}`
    : `rg failed (${err.code ?? "no exit status"})`;
}

/** Output an interrupted run still produced; a cut-off last line is dropped. */
export function completeLines(stdout: string): string {
  const cut = stdout.endsWith("\n") ? stdout : stdout.slice(0, stdout.lastIndexOf("\n") + 1);
  return cut.trim();
}

export function describeRgFailure(
  err: RgExecError,
  mode: RgSearchMode,
  maxMatches: number,
  /** `describeCut` of the deadline that ended the run. */
  cut = `cut at ${RG_PRIOR_MS} ms`
): string {
  if (err.code === "ENOENT") return "(error: ripgrep (rg) not found — install it for fast search)";
  const reason = rgFailureReason(err, cut);
  const partial = completeLines(err.stdout ?? "");
  if (reason === null) return partial ? shapeRgOutput(partial, mode, maxMatches) : "(no matches)";
  if (!partial) return `(search error: ${reason})`;
  return `${shapeRgOutput(partial, mode, maxMatches)}\n[search incomplete: ${reason}]`;
}
