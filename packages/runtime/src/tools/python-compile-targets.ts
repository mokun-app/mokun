/**
 * What `python -m compileall` is run over. Every Python file is the program's
 * own and an error in it fails the check, with one exception the file itself
 * shows: template tags where Python expects code (`class {{ name }}:`,
 * `{% if x %}`) make it the input of a template engine, so its errors are only
 * noted.
 */
import {
  findAuthoredFiles,
  readScannableText,
  workspaceScanPath
} from "../workspace/workspace-scan-utils.js";

/**
 * Project Python files looked through for the folders to compile, shallow ones first.
 * @provenance cap
 */
const PYTHON_SOURCE_LIMIT = 1_000;
/** Folders inside a compiled one that hold installed or tool-owned code. */
const COMPILE_EXCLUDE = String.raw`(^|[/\\])(node_modules|site-packages|\.[^/\\]+)[/\\]`;

/**
 * Strings and comments (consumed, so tags inside them do not count) or, in the
 * capture group, a template tag: `{{ name.part|filter(..) }}` or `{% word .. %}`.
 */
const STRING_COMMENT_OR_TAG =
  /"""[\s\S]*?(?:"""|$)|\x27\x27\x27[\s\S]*?(?:\x27\x27\x27|$)|"(?:\\.|[^"\\\n])*"?|\x27(?:\\.|[^\x27\\\n])*\x27?|#[^\n]*|(\{\{-?\s*[\p{ID_Start}_]\p{ID_Continue}*(?:\s*[.|]\s*[\p{ID_Start}_]\p{ID_Continue}*(?:\([^()\n]*\))?)*\s*-?\}\}|\{%-?\s*[\p{ID_Start}_][^\n]*?%\})/gu;

export interface PythonCompileRun {
  /** `python-compile` decides the verdict; `python-compile-other` only reports. */
  check: "python-compile" | "python-compile-other";
  args: string[];
}

async function isTemplate(workspaceRoot: string, file: string): Promise<boolean> {
  const abs = workspaceScanPath(workspaceRoot, file);
  const source = (abs ? await readScannableText(abs) : null) ?? "";
  return [...source.matchAll(STRING_COMMENT_OR_TAG)].some((match) => match[1] !== undefined);
}

/** A `-x` alternative naming exactly this file, with either path separator. */
function exactPath(file: string): string {
  return file.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll("/", String.raw`[/\\]`);
}

function compileRun(
  check: PythonCompileRun["check"],
  targets: string[],
  exclude: string
): PythonCompileRun[] {
  if (targets.length === 0) return [];
  // Errors only: warnings are not compile failures, and a fresh tree (no .pyc
  // cache) prints them all, pushing the errors out of the capped excerpt.
  const args = ["-W", "ignore", "-m", "compileall", "-q", "-x", exclude, ...targets];
  return [{ check, args }];
}

/**
 * The compile runs over the project's own Python files, whatever its layout;
 * none when it has no Python file. A fixed folder list compiles nothing in a
 * project laid out differently and still exits 0.
 */
export async function pythonCompileRuns(workspaceRoot: string): Promise<PythonCompileRun[]> {
  const { paths } = await findAuthoredFiles({
    workspaceRoot,
    limit: PYTHON_SOURCE_LIMIT,
    filePattern: /\.py$/i
  });
  const files = paths.map((file) => file.replaceAll("\\", "/"));
  const templates: string[] = [];
  for (const file of files) {
    if (await isTemplate(workspaceRoot, file)) templates.push(file);
  }
  // Root files and top-level folders: short enough for any command line.
  const targets = [...new Set(files.map((file) => file.split("/")[0]!))]
    .filter((target) => !templates.includes(target))
    .sort();
  const skipped = templates.length
    ? `${COMPILE_EXCLUDE}|^(?:${templates.map(exactPath).join("|")})$`
    : COMPILE_EXCLUDE;
  return [
    ...compileRun("python-compile", targets, skipped),
    ...compileRun("python-compile-other", templates.sort(), COMPILE_EXCLUDE)
  ];
}
