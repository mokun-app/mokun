/**
 * What `python -m compileall` is run over, split by whether the program reaches
 * it. A folder of code templates or deliberately broken samples holds `.py`
 * files that are not meant to compile: an error there is worth a note, never a
 * failed check. A top-level folder is the project's code when the import system
 * or the run shows it: a package in it, an import of its name from outside, a
 * test module or a script entry point. Root files always are.
 */
import { findAuthoredFiles, readScannableText, workspaceScanPath } from "./workspace-scan-utils.js";

/**
 * Project Python files looked through for the folders to compile, shallow ones first.
 * @provenance cap
 */
const PYTHON_SOURCE_LIMIT = 1_000;
/** Folders inside a compiled one that hold installed or tool-owned code. */
const COMPILE_EXCLUDE = String.raw`(^|[/\\])(node_modules|site-packages|\.[^/\\]+)[/\\]`;

const IDENTIFIER = /^[\p{ID_Start}_][\p{ID_Continue}]*$/u;
const IMPORTED_NAMES = /^[ \t]*(?:from[ \t]+([^\s.]+)|import[ \t]+([^#;\n]+))/gmu;
const ENTRY_POINT = /^if[ \t]+__name__[ \t]*==[ \t]*["']__main__["']/mu;
const TEST_MODULE = /^(?:test_.*|.*_test)\.py$/i;

export interface PythonCompileRun {
  /** `python-compile` decides the verdict; `python-compile-other` only reports. */
  check: "python-compile" | "python-compile-other";
  args: string[];
}

/** First segment of every module name a source imports. */
function importedNames(source: string): string[] {
  return [...source.matchAll(IMPORTED_NAMES)].flatMap((match) =>
    (match[1] ?? match[2] ?? "")
      .split(",")
      .map((name) => name.trim().split(/[\s.]/)[0]!)
      .filter(Boolean)
  );
}

/** A file the import system could name: identifiers all the way down. */
function isModulePath(segments: readonly string[]): boolean {
  const file = segments[segments.length - 1]!.replace(/\.py$/i, "");
  return [...segments.slice(0, -1), file].every((segment) => IDENTIFIER.test(segment));
}

async function programFolders(
  workspaceRoot: string,
  files: readonly string[]
): Promise<Set<string>> {
  const folders = new Set<string>();
  /** Imported name → the top-level folders (or "" for root files) that import it. */
  const importers = new Map<string, Set<string>>();
  for (const file of files) {
    const segments = file.split("/");
    const top = segments.length > 1 ? segments[0]! : "";
    const abs = workspaceScanPath(workspaceRoot, file);
    const source = (abs ? await readScannableText(abs) : null) ?? "";
    for (const name of importedNames(source)) {
      importers.set(name, (importers.get(name) ?? new Set()).add(top));
    }
    if (!top || !isModulePath(segments)) continue;
    const base = segments[segments.length - 1]!;
    const isPackage = base === "__init__.py" && segments.length <= 3;
    if (isPackage || TEST_MODULE.test(base) || ENTRY_POINT.test(source)) folders.add(top);
  }
  for (const [name, from] of importers) {
    if ([...from].some((top) => top !== name)) folders.add(name);
  }
  return folders;
}

function compileRun(check: PythonCompileRun["check"], targets: string[]): PythonCompileRun[] {
  if (targets.length === 0) return [];
  // Errors only: warnings are not compile failures, and a fresh tree (no .pyc
  // cache) prints them all, pushing the errors out of the capped excerpt.
  const args = ["-W", "ignore", "-m", "compileall", "-q", "-x", COMPILE_EXCLUDE, ...targets];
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
  const code = await programFolders(workspaceRoot, files);
  // Root files and top-level folders: short enough for any command line.
  const targets = [...new Set(files.map((file) => file.split("/")[0]!))].sort();
  const reached = (target: string): boolean => /\.py$/i.test(target) || code.has(target);
  return [
    ...compileRun("python-compile", targets.filter(reached)),
    ...compileRun(
      "python-compile-other",
      targets.filter((target) => !reached(target))
    )
  ];
}
