import { existsSync } from "node:fs";
import path from "node:path";
import { loadProjectCheckCommands } from "./project-check-commands.js";
import { opClass, type LearnedDeadlineSpec } from "../utils/learned-deadline.js";
import { HARNESS_DIR_NAME } from "../utils/path-identity.js";
import { resolveEcosystemTest } from "./project-test-ecosystems.js";
import {
  declaresPackageDependencies,
  detectPackageManager,
  readPackageManifest
} from "./project-tooling-probe.js";
import { testScriptStartsExternalService } from "./test-environment.js";
import { binaryOnPath, isExecutable, resolveNodeBin } from "./project-test-binaries.js";
import { oneShotWords, tryAllowlistedTestCommand, watchesFiles } from "./project-test-declared.js";
import {
  hasPythonTestMarker,
  hasPythonTests,
  isPythonInterpreter,
  resolvePytestBinary
} from "./project-test-python.js";

export interface ResolvedProjectTest {
  command: string;
  args: string[];
  label: string;
  /** Folder under the workspace the command runs in, where the change is in a project of its own. */
  folder?: string;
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
  // Vitest ends by the flag `oneShotRunnerFlags` hands it.
  if (watchesFiles(testScript) && !/\bvitest\b/.test(testScript)) {
    return runWatchScriptOnce(workspaceRoot, testScript, program);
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

/** The command of a watching test script, run once without its watch mode; a compound one is left to the user. */
async function runWatchScriptOnce(
  workspaceRoot: string,
  script: string,
  program: string | null
): Promise<ProjectTestResolution> {
  const command =
    program && !/["']/.test(script)
      ? (resolveNodeBin(workspaceRoot, program) ?? (await binaryOnPath(program)))
      : null;
  if (!command)
    return { skipped: true, skipReason: "the test script watches files and never ends" };
  return { command, args: oneShotWords(script).slice(1), label: "npm-test" };
}

/** The listed command only starts the package's own test script, and that one watches. */
function startsWatchScript(workspaceRoot: string, test: ResolvedProjectTest): boolean {
  if (!["npm", "pnpm", "yarn"].includes(test.command)) return false;
  const read = readPackageManifest(workspaceRoot);
  const scripts = read.status === "ok" ? read.pkg.scripts : undefined;
  return watchesFiles(followScriptHandoff(scripts ?? {}, "test").body);
}

/**
 * One run that passes on an empty suite. Vitest collects hidden folders, so a
 * package unpacked in Mokun's own folder would count as the project's tests.
 */
export const VITEST_ONE_SHOT_FLAGS = [
  "--run",
  "--passWithNoTests",
  `--exclude=${HARNESS_DIR_NAME}/**`
];

/**
 * Flags that make the runner the script calls finish once and pass on an empty
 * suite: Vitest's and Jest's own. Another runner gets none — `node --test` reads
 * `--run` as "run a package.json script" and fails.
 */
function oneShotRunnerFlags(script: string): string[] {
  if (/\bvitest\b/.test(script)) return VITEST_ONE_SHOT_FLAGS;
  if (/\bjest\b/.test(script)) return ["--passWithNoTests"];
  return [];
}

/**
 * The program a plain one-command package script starts (`vitest run`), or
 * null for compound scripts, env prefixes and anything not a bare program name.
 */
export function simpleScriptProgram(script: string): string | null {
  const first = script.trim().split(/\s+/)[0] ?? "";
  if (!/^[A-Za-z0-9@][\w.-]*$/.test(first) || /[;&|`$<>()]/.test(script)) return null;
  return first;
}

/**
 * Exit status a POSIX shell reports when the command it was told to run does not exist.
 * @provenance external
 */
export const COMMAND_NOT_FOUND_EXIT = 127;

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
    if (preferred && !startsWatchScript(workspaceRoot, preferred)) return preferred;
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
