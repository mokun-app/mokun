import { existsSync, readdirSync, readFileSync } from "node:fs";
import { access, constants } from "node:fs/promises";
import path from "node:path";
import { buildUserToolEnv, findUserTool } from "../platform/user-tool-env.js";
import { venvExecutable } from "../platform/venv-paths.js";
import { INSTRUCTION_BASENAMES, loadProjectCheckCommands } from "../agent/project-instructions.js";
import { PROJECT_MANIFEST_FILES } from "./project-scope.js";
import { opClass, type LearnedDeadlineSpec } from "../utils/learned-deadline.js";
import { resolveEcosystemTest } from "./project-test-ecosystems.js";
import { findAuthoredFiles } from "./workspace-scan-utils.js";
import {
  declaresPackageDependencies,
  detectPackageManager,
  readPackageManifest
} from "./project-tooling-probe.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { testScriptStartsExternalService } from "./test-environment.js";

export interface ResolvedProjectTest {
  command: string;
  args: string[];
  label: string;
}

export interface SkippedProjectTest {
  skipped: true;
  skipReason: string;
  /** The project has no tests to run (a disk fact), as against tests the harness could not run. */
  notApplicable?: true;
}

export type ProjectTestResolution = ResolvedProjectTest | SkippedProjectTest;

/**
 * Test suites routinely take longer than a lint pass: under a lint-sized
 * deadline any real suite was cut and reported as "unavailable", so the
 * verifier silently never ran tests.
 * @provenance prior
 */
const PROJECT_TEST_PRIOR_MS = 180_000;
/**
 * Cap: what a hung test run may cost one verify pass.
 * @provenance cap
 */
const PROJECT_TEST_CEILING_MS = 900_000;

/** Learned deadline of a test run (`test:vitest-related`); `label` is one of the fixed labels resolved here. */
export function testRunDeadline(label: string): LearnedDeadlineSpec {
  return {
    key: opClass("test", label),
    priorMs: PROJECT_TEST_PRIOR_MS,
    ceilingMs: PROJECT_TEST_CEILING_MS
  };
}

async function isExecutable(binPath: string): Promise<boolean> {
  try {
    await access(binPath, constants.X_OK);
    return true;
  } catch (error) {
    noteSuppressedError("project-test-resolve.isExecutable", error, "probe");
    return false;
  }
}

/** Where `name` resolves on the PATH the user's own tools see, without running it. */
export function binaryOnPath(name: string): Promise<string | null> {
  return Promise.resolve(findUserTool(name, buildUserToolEnv()));
}

async function resolvePytestBinary(workspaceRoot: string): Promise<string | null> {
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
function isPythonInterpreter(bin: string): boolean {
  return /^python3?(\.exe)?$/i.test(path.basename(bin));
}

/**
 * A pytest project: its config, or a `tests` folder holding Python files. The
 * folder alone says nothing — PHP, Swift (`Tests/` on a case-insensitive
 * volume) and others keep their tests in one of that name.
 */
function hasPythonTestMarker(workspaceRoot: string): boolean {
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
async function hasPythonTests(workspaceRoot: string): Promise<boolean> {
  const tests = path.join(workspaceRoot, "tests");
  if (existsSync(tests) && readdirSync(tests).some((name) => name.endsWith(".py"))) return true;
  const { paths } = await findAuthoredFiles({
    workspaceRoot,
    limit: 1,
    filePattern: /(?:^|\/)(?:test_[^/]*|[^/]*_test)\.py$/i
  });
  return paths.length > 0;
}

/** Files beside the project manifests in which a test run is defined. */
const TEST_CONFIG_FILES: ReadonlySet<string> = new Set([
  ...PROJECT_MANIFEST_FILES,
  "pytest.ini",
  "tox.ini",
  "setup.cfg",
  "Rakefile",
  ".rspec",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "settings.gradle",
  "settings.gradle.kts",
  "composer.json",
  "phpunit.xml",
  "phpunit.xml.dist"
]);
const DOTNET_PROJECT_FILE = /\.(?:sln|slnx|csproj|fsproj|vbproj)$/i;

/**
 * Whether tests that cannot run here are a fact about this machine rather than
 * about the work. False when the run wrote what defines the test run (a
 * manifest, the file the test script runs, declared check commands), or when
 * the script's program is a dependency of the project that is not installed.
 */
export async function unrunTestsAreTheMachines(
  workspaceRoot: string,
  writtenFiles: readonly string[]
): Promise<boolean> {
  const written = writtenFiles.map((file) =>
    (path.isAbsolute(file) ? path.relative(workspaceRoot, file) : file).replace(/^\.\//, "")
  );
  const defines = (file: string): boolean =>
    TEST_CONFIG_FILES.has(path.basename(file)) || DOTNET_PROJECT_FILE.test(file);
  if (written.some(defines)) return false;
  const declaresChecks = loadProjectCheckCommands(workspaceRoot).length > 0;
  const instructions: readonly string[] = INSTRUCTION_BASENAMES;
  if (declaresChecks && written.some((file) => instructions.includes(path.basename(file))))
    return false;

  const read = readPackageManifest(workspaceRoot);
  if (read.status !== "ok") return true;
  const scripts: Record<string, unknown> =
    read.pkg.scripts && typeof read.pkg.scripts === "object" ? read.pkg.scripts : {};
  const script = followScriptHandoff(scripts, "test").body;
  if (script.split(/\s+/).some((token) => written.includes(token.replace(/^\.\//, ""))))
    return false;
  const program = simpleScriptProgram(script);
  const declared = { ...read.pkg.dependencies, ...read.pkg.devDependencies };
  if (!program || !(program in declared)) return true;
  return Boolean(resolveNodeBin(workspaceRoot, program) ?? (await binaryOnPath(program)));
}

/** A script the user runs on purpose may start services; the harness's own pick never does. */
const EXTERNAL_SERVICE_SKIP =
  "the test script starts external services (containers) — run it yourself, the harness does not";

/** A script that only runs another script of the same package (`yarn test:app`, `npm run unit`). */
const SCRIPT_HANDOFF = /^(?:npm\s+run|yarn(?:\s+run)?|pnpm(?:\s+run)?|bun\s+run)\s+([\w:.-]+)$/;

/**
 * The script `name` ends in once hand-offs to sibling scripts are followed, so
 * the test command is read from the script that does the work. Stops at a
 * cycle or a script that does more than hand off.
 */
export function followScriptHandoff(
  scripts: Record<string, unknown>,
  name: string
): { name: string; body: string } {
  const seen = new Set<string>();
  let current = name;
  for (;;) {
    const body = typeof scripts[current] === "string" ? (scripts[current] as string).trim() : "";
    const next = SCRIPT_HANDOFF.exec(body)?.[1];
    seen.add(current);
    if (!next || seen.has(next) || typeof scripts[next] !== "string")
      return { name: current, body };
    current = next;
  }
}

/**
 * The package manager that runs the project's scripts: its own when installed,
 * else npm, which comes with Node and runs any package's scripts.
 */
async function scriptRunner(workspaceRoot: string): Promise<string> {
  const pm = detectPackageManager(workspaceRoot);
  return pm === "npm" || (await binaryOnPath(pm)) ? pm : "npm";
}

async function resolveNodeTest(workspaceRoot: string): Promise<ProjectTestResolution | null> {
  const read = readPackageManifest(workspaceRoot);
  if (read.status === "missing") return null;
  if (read.status === "invalid") return { skipped: true, skipReason: "invalid package.json" };
  const manifest = read.pkg;
  const scripts: Record<string, unknown> =
    manifest.scripts && typeof manifest.scripts === "object" ? manifest.scripts : {};
  const target = followScriptHandoff(scripts, "test");
  const testScript = target.body;
  if (!testScript || /echo\s/i.test(testScript)) return null;
  if (testScriptStartsExternalService(manifest))
    return { skipped: true, skipReason: EXTERNAL_SERVICE_SKIP };
  if (
    declaresPackageDependencies(manifest) &&
    !existsSync(path.join(workspaceRoot, "node_modules"))
  ) {
    return {
      skipped: true,
      skipReason: "no node_modules — install dependencies before trusting test script"
    };
  }
  const program = simpleScriptProgram(testScript);
  if (program && !resolveNodeBin(workspaceRoot, program) && !(await binaryOnPath(program))) {
    return {
      skipped: true,
      skipReason: `${program} is not installed — run the dependency install`
    };
  }
  const pm = await scriptRunner(workspaceRoot);
  const script = pm === detectPackageManager(workspaceRoot) ? ["test"] : ["run", target.name];
  const flags = oneShotRunnerFlags(testScript);
  return {
    command: pm,
    args: pm === "npm" && flags.length > 0 ? [...script, "--", ...flags] : [...script, ...flags],
    label: "npm-test"
  };
}

/**
 * Flags that make the runner the script calls finish once and pass on an empty
 * suite: Vitest's and Jest's own. Another runner gets none — `node --test` reads
 * `--run` as "run a package.json script" and fails.
 */
function oneShotRunnerFlags(script: string): string[] {
  if (/\bvitest\b/.test(script)) return ["--run", "--passWithNoTests"];
  if (/\bjest\b/.test(script)) return ["--passWithNoTests"];
  return [];
}

const ALLOWLIST_PREFIXES = [
  "npm run test",
  "pnpm run test",
  "npm test",
  "pnpm test",
  "yarn test",
  "bun test",
  "cargo test",
  "go test",
  "tsc --noemit",
  "vitest",
  "pytest"
] as const;

function isRejectedDeclaredCommand(command: string): boolean {
  const c = command.trim();
  if (/\b(curl|wget|sudo)\b/i.test(c)) return true;
  if (/(^|\s)rm(\s|$)/i.test(c)) return true;
  if (/\|[ \t]*(ba)?sh\b/i.test(c)) return true;
  // Watch / UI modes never finish — a check must run once and exit.
  if (/(?:^|\s)(?:--watch(?:All)?|-w|watch|--ui)(?=\s|=|$)/.test(c)) return true;
  return false;
}

function normalizeDeclaredCommand(raw: string): string {
  let command = raw.trim().replace(/^\$\s+/, "");
  if (/^npx\s+(vitest|tsc)\b/i.test(command)) {
    command = command.replace(/^npx\s+/i, "");
  }
  return command;
}

function matchAllowlistPrefix(command: string): string | undefined {
  const lower = command.toLowerCase();
  for (const prefix of ALLOWLIST_PREFIXES) {
    if (lower === prefix || lower.startsWith(`${prefix} `) || lower.startsWith(`${prefix}\t`)) {
      return prefix;
    }
  }
  return undefined;
}

/** `node_modules/.bin/<name>` of the workspace or of an ancestor (hoisted workspaces). */
export function resolveNodeBin(workspaceRoot: string, name: string): string | null {
  for (let dir = path.resolve(workspaceRoot); ; dir = path.dirname(dir)) {
    const binPath = path.join(dir, "node_modules", ".bin", name);
    if (existsSync(binPath)) return binPath;
    if (path.dirname(dir) === dir) return null;
  }
}

/**
 * The program a plain one-command package script starts (`vitest run`), or
 * null for compound scripts, env prefixes and anything not a bare program name.
 */
function simpleScriptProgram(script: string): string | null {
  const first = script.trim().split(/\s+/)[0] ?? "";
  if (!/^[A-Za-z0-9@][\w.-]*$/.test(first) || /[;&|`$<>()]/.test(script)) return null;
  return first;
}

/**
 * Exit status a POSIX shell reports when the command it was told to run does not exist.
 * @provenance external
 */
export const COMMAND_NOT_FOUND_EXIT = 127;

function hasNodeTestWorkspace(workspaceRoot: string): boolean {
  return (
    existsSync(path.join(workspaceRoot, "package.json")) &&
    existsSync(path.join(workspaceRoot, "node_modules"))
  );
}

async function canRunPackageManager(
  workspaceRoot: string,
  pm: "npm" | "pnpm" | "yarn" | "bun"
): Promise<boolean> {
  if (!hasNodeTestWorkspace(workspaceRoot)) return false;
  if (pm === "npm") return true;
  if (pm === "pnpm") {
    return detectPackageManager(workspaceRoot) === "pnpm" || Boolean(await binaryOnPath("pnpm"));
  }
  if (pm === "yarn") {
    return detectPackageManager(workspaceRoot) === "yarn" || Boolean(await binaryOnPath("yarn"));
  }
  return (
    existsSync(path.join(workspaceRoot, "bun.lock")) ||
    existsSync(path.join(workspaceRoot, "bun.lockb")) ||
    Boolean(await binaryOnPath("bun"))
  );
}

async function tryAllowlistedTestCommand(
  workspaceRoot: string,
  raw: string
): Promise<ResolvedProjectTest | null> {
  if (isRejectedDeclaredCommand(raw)) return null;
  const command = normalizeDeclaredCommand(raw);
  const prefix = matchAllowlistPrefix(command);
  if (!prefix) return null;
  const tokens = command.split(/\s+/).filter(Boolean);
  const args = tokens.slice(1);

  if (prefix === "pnpm test" || prefix === "pnpm run test") {
    if (!(await canRunPackageManager(workspaceRoot, "pnpm"))) return null;
    return { command: "pnpm", args, label: "agents-md-pnpm-test" };
  }
  if (prefix === "npm test" || prefix === "npm run test") {
    if (!(await canRunPackageManager(workspaceRoot, "npm"))) return null;
    return { command: "npm", args, label: "agents-md-npm-test" };
  }
  if (prefix === "yarn test") {
    if (!(await canRunPackageManager(workspaceRoot, "yarn"))) return null;
    return { command: "yarn", args, label: "agents-md-yarn-test" };
  }
  if (prefix === "bun test") {
    if (!(await canRunPackageManager(workspaceRoot, "bun"))) return null;
    return { command: "bun", args, label: "agents-md-bun-test" };
  }
  if (prefix === "vitest") {
    const bin = resolveNodeBin(workspaceRoot, "vitest");
    if (!bin) return null;
    return { command: bin, args, label: "agents-md-vitest" };
  }
  if (prefix === "pytest") {
    if (!hasPythonTestMarker(workspaceRoot)) return null;
    const bin = await resolvePytestBinary(workspaceRoot);
    if (!bin) return null;
    if (isPythonInterpreter(bin)) {
      return { command: bin, args: ["-m", "pytest", ...args], label: "agents-md-pytest" };
    }
    return { command: bin, args, label: "agents-md-pytest" };
  }
  if (prefix === "cargo test") {
    if (!existsSync(path.join(workspaceRoot, "Cargo.toml"))) return null;
    const cargo = (await isExecutable(path.join(workspaceRoot, ".cargo", "bin", "cargo")))
      ? path.join(workspaceRoot, ".cargo", "bin", "cargo")
      : await binaryOnPath("cargo");
    if (!cargo) return null;
    return { command: cargo, args, label: "agents-md-cargo-test" };
  }
  if (prefix === "go test") {
    if (!existsSync(path.join(workspaceRoot, "go.mod"))) return null;
    const go = await binaryOnPath("go");
    if (!go) return null;
    return { command: go, args, label: "agents-md-go-test" };
  }
  if (prefix === "tsc --noemit") {
    const tsconfig =
      existsSync(path.join(workspaceRoot, "tsconfig.json")) ||
      existsSync(path.join(workspaceRoot, "jsconfig.json"));
    const bin = resolveNodeBin(workspaceRoot, "tsc") ?? (await binaryOnPath("tsc"));
    if (!tsconfig || !bin) return null;
    return { command: bin, args, label: "agents-md-tsc" };
  }
  return null;
}

/**
 * Pick one test runner from AGENTS.md allowlisted checks, else ecosystem
 * markers ∩ available binary. Never guesses: marker without binary ⇒ skipped.
 */
export async function resolveProjectTestCommand(
  workspaceRoot: string,
  options?: { checkCommands?: readonly string[] }
): Promise<ProjectTestResolution> {
  const listed = options?.checkCommands ?? loadProjectCheckCommands(workspaceRoot);
  for (const raw of listed) {
    const preferred = await tryAllowlistedTestCommand(workspaceRoot, raw);
    if (preferred) return preferred;
  }

  const node = await resolveNodeTest(workspaceRoot);
  if (node) return node;

  if (hasPythonTestMarker(workspaceRoot)) {
    const bin = await resolvePytestBinary(workspaceRoot);
    if (!bin) {
      // A config without a single test is nothing to run: other ecosystems get their turn.
      if (await hasPythonTests(workspaceRoot)) {
        return { skipped: true, skipReason: "the project has tests but pytest is unavailable" };
      }
    } else if (isPythonInterpreter(bin)) {
      return { command: bin, args: ["-m", "pytest", "-q"], label: "pytest" };
    } else {
      return { command: bin, args: ["-q"], label: "pytest" };
    }
  }

  if (existsSync(path.join(workspaceRoot, "Cargo.toml"))) {
    const cargo = (await isExecutable(path.join(workspaceRoot, ".cargo", "bin", "cargo")))
      ? path.join(workspaceRoot, ".cargo", "bin", "cargo")
      : await binaryOnPath("cargo");
    if (!cargo) {
      return { skipped: true, skipReason: "Cargo.toml present but cargo unavailable" };
    }
    return { command: cargo, args: ["test", "--quiet"], label: "cargo-test" };
  }

  if (existsSync(path.join(workspaceRoot, "go.mod"))) {
    const go = await binaryOnPath("go");
    if (!go) {
      return { skipped: true, skipReason: "go.mod present but go unavailable" };
    }
    return { command: go, args: ["test", "./..."], label: "go-test" };
  }

  const ecosystem = await resolveEcosystemTest(workspaceRoot, binaryOnPath);
  if (ecosystem) return ecosystem;

  return {
    skipped: true,
    skipReason: "no test runner marker for any ecosystem",
    notApplicable: true
  };
}

/** Source files whose change can break tests (docs, assets and lockfiles cannot). */
const TESTABLE_SOURCE_RE =
  /\.(?:[cm]?[jt]sx?|vue|svelte|py|go|rs|rb|java|kt|swift|cs|php|ex|exs|dart|scala)$/i;

export function isTestableSourceChange(relPath: string): boolean {
  return TESTABLE_SOURCE_RE.test(relPath) && !/(^|\/)node_modules\//.test(relPath);
}

export type AffectedTestResolution =
  (ResolvedProjectTest & { scope: "affected" | "full" }) | SkippedProjectTest;

/**
 * The tests a change can break, as one command: vitest `related`, jest
 * `--findRelatedTests`, the matching pytest files, the touched Go packages.
 * Where no runner can scope by file (cargo, declared commands), the project's
 * full test command runs instead (`scope: "full"`).
 */
export async function resolveAffectedTestCommand(
  workspaceRoot: string,
  changedFiles: readonly string[]
): Promise<AffectedTestResolution> {
  const sources = [...new Set(changedFiles.map((p) => p.replace(/^\.\//, "")))].filter(
    isTestableSourceChange
  );
  if (sources.length === 0)
    return { skipped: true, skipReason: "no testable source changed", notApplicable: true };

  const scoped =
    (await resolveNodeRelatedTests(workspaceRoot, sources)) ??
    (await resolvePytestRelatedTests(workspaceRoot, sources)) ??
    (await resolveGoPackageTests(workspaceRoot, sources));
  if (scoped) return scoped;

  const full = await resolveProjectTestCommand(workspaceRoot);
  return "skipped" in full ? full : { ...full, scope: "full" };
}

async function resolveNodeRelatedTests(
  workspaceRoot: string,
  sources: readonly string[]
): Promise<AffectedTestResolution | null> {
  const read = readPackageManifest(workspaceRoot);
  if (read.status !== "ok") return null;
  const manifest = read.pkg;
  if (testScriptStartsExternalService(manifest)) return null;
  const scripts: Record<string, unknown> =
    manifest.scripts && typeof manifest.scripts === "object" ? manifest.scripts : {};
  const testScript = followScriptHandoff(scripts, "test").body;
  const jsSources = sources.filter((p) => /\.(?:[cm]?[jt]sx?|vue|svelte)$/i.test(p));
  if (jsSources.length === 0) return null;
  const vitest = resolveNodeBin(workspaceRoot, "vitest");
  if (/\bvitest\b/.test(testScript) && vitest && (await isExecutable(vitest))) {
    return {
      command: vitest,
      args: ["related", "--run", "--passWithNoTests", ...jsSources],
      label: "vitest-related",
      scope: "affected"
    };
  }
  const jest = resolveNodeBin(workspaceRoot, "jest");
  if (/\bjest\b/.test(testScript) && jest && (await isExecutable(jest))) {
    return {
      command: jest,
      args: ["--findRelatedTests", ...jsSources, "--passWithNoTests"],
      label: "jest-related",
      scope: "affected"
    };
  }
  return null;
}

/** `pkg/mod.py` → `tests/test_mod.py`, `pkg/test_mod.py`, `pkg/mod_test.py` (existing ones only). */
async function resolvePytestRelatedTests(
  workspaceRoot: string,
  sources: readonly string[]
): Promise<AffectedTestResolution | null> {
  const py = sources.filter((p) => p.endsWith(".py"));
  if (py.length === 0 || !hasPythonTestMarker(workspaceRoot)) return null;
  const tests = new Set<string>();
  for (const rel of py) {
    const base = path.basename(rel, ".py");
    const dir = path.dirname(rel);
    if (/^test_|_test$/.test(base)) {
      tests.add(rel);
      continue;
    }
    for (const candidate of [
      path.join(dir, `test_${base}.py`),
      path.join(dir, `${base}_test.py`),
      path.join("tests", `test_${base}.py`),
      path.join(dir, "tests", `test_${base}.py`)
    ]) {
      if (existsSync(path.join(workspaceRoot, candidate))) tests.add(candidate);
    }
  }
  if (tests.size === 0) return null;
  const bin = await resolvePytestBinary(workspaceRoot);
  if (!bin) return null;
  const viaModule = isPythonInterpreter(bin);
  return {
    command: bin,
    args: [...(viaModule ? ["-m", "pytest"] : []), "-q", ...[...tests].sort()],
    label: "pytest-related",
    scope: "affected"
  };
}

async function resolveGoPackageTests(
  workspaceRoot: string,
  sources: readonly string[]
): Promise<AffectedTestResolution | null> {
  const goFiles = sources.filter((p) => p.endsWith(".go"));
  if (goFiles.length === 0 || !existsSync(path.join(workspaceRoot, "go.mod"))) return null;
  const go = await binaryOnPath("go");
  if (!go) return null;
  const packages = [...new Set(goFiles.map((p) => `./${path.dirname(p)}`.replace(/\/\.$/, "")))];
  return {
    command: go,
    args: ["test", ...packages.sort()],
    label: "go-test-packages",
    scope: "affected"
  };
}
