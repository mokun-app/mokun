/** Finding pytest for a project, and whether the project has Python tests at all. */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { venvExecutable } from "../platform/venv-paths.js";
import { findAuthoredFiles } from "../workspace/workspace-scan-utils.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { binaryOnPath, isExecutable } from "./project-test-binaries.js";

export async function resolvePytestBinary(workspaceRoot: string): Promise<string | null> {
  const venvRoot = path.join(workspaceRoot, ".venv");
  const venvPytest = venvExecutable(venvRoot, "pytest");
  if (await isExecutable(venvPytest)) return venvPytest;
  const venvPython = venvExecutable(venvRoot, "python");
  if (await isExecutable(venvPython)) return venvCanImportPytest(venvRoot) ? venvPython : null;
  return binaryOnPath("pytest");
}

/**
 * Whether a virtualenv without a `pytest` script can still run `-m pytest`:
 * the package sits in its site-packages, or it shares the system's.
 */
function venvCanImportPytest(venvRoot: string): boolean {
  const lib = path.join(venvRoot, "lib");
  const libs = existsSync(lib) ? readdirSync(lib).map((name) => path.join(lib, name)) : [];
  // Windows keeps them in `Lib/site-packages`, without a version folder.
  if ([lib, ...libs].some((dir) => existsSync(path.join(dir, "site-packages", "pytest"))))
    return true;
  const config = path.join(venvRoot, "pyvenv.cfg");
  return (
    existsSync(config) &&
    /^include-system-site-packages\s*=\s*true\s*$/im.test(readFileSync(config, "utf8"))
  );
}

/**
 * Exit status pytest documents for a run that collected no test.
 * @provenance external
 */
const PYTEST_NO_TESTS_EXIT = 5;

/** A pytest run (label resolved here) that found nothing to run: no verdict on the code. */
export function collectedNoTests(label: string, code: number): boolean {
  return code === PYTEST_NO_TESTS_EXIT && /(?:^|-)pytest(?:-|$)/.test(label);
}

/** A resolved pytest binary that is the interpreter itself (run as `-m pytest`). */
export function isPythonInterpreter(bin: string): boolean {
  return /^python3?(\.exe)?$/i.test(path.basename(bin));
}

/**
 * A pytest project: its config, or a `tests` folder holding Python files. The
 * folder alone says nothing — PHP, Swift (`Tests/` on a case-insensitive
 * volume) and others keep their tests in one of that name.
 */
export function hasPythonTestMarker(workspaceRoot: string): boolean {
  if (existsSync(path.join(workspaceRoot, "pytest.ini"))) return true;
  if (existsSync(path.join(workspaceRoot, "pyproject.toml"))) return true;
  try {
    return readdirSync(path.join(workspaceRoot, "tests")).some((name) => name.endsWith(".py"));
  } catch (error) {
    noteSuppressedError("project-test-resolve.hasPythonTestMarker", error, "probe");
    return false;
  }
}

/** Whether the project holds Python tests, as against only a config a test runner would read. */
export async function hasPythonTests(workspaceRoot: string): Promise<boolean> {
  const tests = path.join(workspaceRoot, "tests");
  if (existsSync(tests) && readdirSync(tests).some((name) => name.endsWith(".py"))) return true;
  const { paths } = await findAuthoredFiles({
    workspaceRoot,
    limit: 1,
    filePattern: /(?:^|\/)(?:test_[^/]*|[^/]*_test)\.py$/i
  });
  return paths.length > 0;
}
