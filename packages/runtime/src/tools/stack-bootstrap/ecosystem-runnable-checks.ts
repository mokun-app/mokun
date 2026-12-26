import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { venvExecutable } from "../../platform/venv-paths.js";
import {
  BUILD_TIMEOUT_MS,
  buildDeadline,
  runCommand,
  runCommandDetailed,
  tailOutput
} from "./run-command.js";
import { describeUnavailable } from "../../sandbox/run-user-command.js";
import { pythonCompileRuns } from "../python-compile-targets.js";
import type { ProjectVerifyCheck } from "../project-verify-static-checks.js";
import { truncateTrimmed } from "../../utils/text-utils.js";

const OUTPUT_MAX_CHARS = 1_500;

/** Schema files a CLI validates; the package-local binary wins over `npx`. */
const SCHEMA_VALIDATORS: ReadonlyArray<{
  check: string;
  schemaFile: string;
  bin: string;
  args: string[];
}> = [
  {
    check: "prisma-validate",
    schemaFile: "prisma/schema.prisma",
    bin: "prisma",
    args: ["validate"]
  }
];

/** Nearest ancestor of `projectRoot` (up to `boundary`) that holds a `node_modules` folder. */
export function findNodeModulesRoot(projectRoot: string, boundary: string): string | null {
  let current = path.resolve(projectRoot);
  const limit = path.resolve(boundary);
  while (current === limit || current.startsWith(`${limit}${path.sep}`)) {
    if (existsSync(path.join(current, "node_modules"))) return current;
    if (current === limit) break;
    current = path.dirname(current);
  }
  return null;
}

async function commandCheck(
  check: string,
  command: string,
  args: string[],
  workspaceRoot: string,
  priorMs = BUILD_TIMEOUT_MS,
  extraReadOnlyPaths: string[] = []
): Promise<ProjectVerifyCheck> {
  const outcome = await runCommandDetailed(
    command,
    args,
    workspaceRoot,
    buildDeadline(check, priorMs),
    extraReadOnlyPaths
  );
  const result = outcome.result;
  if (!result) {
    return {
      check,
      success: true,
      skipped: true,
      skipReason: describeUnavailable(command, outcome),
      unavailable: true,
      output: ""
    };
  }
  const output = truncateTrimmed(tailOutput(result.stdout, result.stderr), OUTPUT_MAX_CHARS);
  return {
    check,
    success: result.code === 0,
    output: output || (result.code === 0 ? "ok" : "failed")
  };
}

/** Compile runs and `django-check` of a project with its own `.venv`. */
async function pythonChecks(workspaceRoot: string): Promise<ProjectVerifyCheck[]> {
  const checks: ProjectVerifyCheck[] = [];
  const venvPython = venvExecutable(".venv", "python");
  if (existsSync(path.join(workspaceRoot, venvPython))) {
    for (const run of await pythonCompileRuns(workspaceRoot)) {
      checks.push(await commandCheck(run.check, venvPython, run.args, workspaceRoot, 120_000));
    }
    if (existsSync(path.join(workspaceRoot, "manage.py"))) {
      checks.push(
        await commandCheck(
          "django-check",
          venvPython,
          ["manage.py", "check"],
          workspaceRoot,
          120_000
        )
      );
    }
    // pytest lives in runProjectTests — avoid double-running.
  }
  return checks;
}

/** Runnable/build checks for non-Node ecosystems (Node checks stay in runnable-gate.ts). */
export async function runEcosystemRunnableChecks(
  workspaceRoot: string,
  dependencyBoundary = workspaceRoot
): Promise<ProjectVerifyCheck[]> {
  const checks: ProjectVerifyCheck[] = [];

  for (const validator of SCHEMA_VALIDATORS) {
    if (!existsSync(path.join(workspaceRoot, validator.schemaFile))) continue;
    const modulesRoot = findNodeModulesRoot(workspaceRoot, dependencyBoundary);
    const localBin = path.join(modulesRoot ?? workspaceRoot, "node_modules", ".bin", validator.bin);
    checks.push(
      existsSync(localBin)
        ? await commandCheck(
            validator.check,
            localBin,
            validator.args,
            workspaceRoot,
            BUILD_TIMEOUT_MS,
            // The resolved dependency tree may sit above the project root.
            modulesRoot && modulesRoot !== workspaceRoot
              ? [path.join(modulesRoot, "node_modules")]
              : []
          )
        : await commandCheck(
            validator.check,
            "npx",
            [validator.bin, ...validator.args, "--schema", validator.schemaFile],
            workspaceRoot
          )
    );
  }

  if (existsSync(path.join(workspaceRoot, "Cargo.toml"))) {
    // Tests live in runProjectTests (linter-runner) — only build here.
    checks.push(await commandCheck("cargo-build", "cargo", ["build"], workspaceRoot));
  }

  if (existsSync(path.join(workspaceRoot, "go.mod"))) {
    checks.push(await commandCheck("go-build", "go", ["build", "./..."], workspaceRoot));
  }

  if (existsSync(path.join(workspaceRoot, "Package.swift"))) {
    checks.push(await commandCheck("swift-build", "swift", ["build"], workspaceRoot));
  }

  checks.push(...(await pythonChecks(workspaceRoot)));

  const xcodeProjects = xcodeProjectNames(workspaceRoot);
  for (const projectName of xcodeProjects.names) {
    const isWorkspace = projectName.endsWith(".xcworkspace");
    checks.push(await xcodeProjectCheck(workspaceRoot, projectName, isWorkspace));
  }
  if (xcodeProjects.truncated) {
    checks.push({
      check: "xcode-projects-truncated",
      success: true,
      skipped: true,
      skipReason: "at most four Xcode projects are built per project root",
      output: "Some Xcode projects or workspaces in this root were not built."
    });
  }

  return checks;
}

/** The first scheme `xcodebuild -list` names, or the check result that says why there is none. */
async function xcodeScheme(
  workspaceRoot: string,
  check: string,
  target: string[]
): Promise<{ scheme: string } | ProjectVerifyCheck> {
  const listed = await runCommand("xcodebuild", [...target, "-list", "-json"], workspaceRoot);
  if (!listed) {
    return {
      check,
      success: true,
      skipped: true,
      skipReason: "xcodebuild unavailable",
      unavailable: true,
      output: ""
    };
  }
  const listingOutput = tailOutput(listed.stdout, listed.stderr);
  if (listed.code !== 0) {
    // Command Line Tools alone ship an `xcodebuild` that refuses every action:
    // if it cannot even name its version, the project was never looked at.
    const version = await runCommand("xcodebuild", ["-version"], workspaceRoot);
    if (version?.code !== 0) {
      return {
        check,
        success: true,
        skipped: true,
        skipReason: "xcodebuild cannot run here (no full Xcode selected)",
        unavailable: true,
        output: truncateTrimmed(listingOutput, OUTPUT_MAX_CHARS)
      };
    }
    return {
      check,
      success: false,
      output: truncateTrimmed(
        listingOutput || "xcodebuild could not list project schemes.",
        OUTPUT_MAX_CHARS
      )
    };
  }
  let schemes: string[] = [];
  try {
    const listing = JSON.parse(listed.stdout) as {
      project?: { schemes?: unknown };
      workspace?: { schemes?: unknown };
    };
    const rawSchemes = listing.project?.schemes ?? listing.workspace?.schemes;
    if (Array.isArray(rawSchemes))
      schemes = rawSchemes.filter((scheme): scheme is string => typeof scheme === "string");
  } catch (error) {
    return {
      check,
      success: false,
      output: `xcodebuild returned an invalid scheme listing: ${String(error)}`
    };
  }
  const scheme = schemes[0];
  if (!scheme) {
    return {
      check,
      success: false,
      output: "xcodebuild did not report a buildable scheme for this project."
    };
  }
  return { scheme };
}

async function xcodeProjectCheck(
  workspaceRoot: string,
  projectName: string,
  isWorkspace: boolean
): Promise<ProjectVerifyCheck> {
  const check = `xcodebuild:${projectName}`;
  const targetFlag = isWorkspace ? "-workspace" : "-project";
  const listed = await xcodeScheme(workspaceRoot, check, [targetFlag, projectName]);
  if (!("scheme" in listed)) return listed;
  const { scheme } = listed;
  const outcome = await runCommandDetailed(
    "xcodebuild",
    [targetFlag, projectName, "-scheme", scheme, "build", "CODE_SIGNING_ALLOWED=NO"],
    workspaceRoot,
    buildDeadline("xcodebuild")
  );
  const result = outcome.result;
  if (!result) {
    return {
      check,
      success: true,
      skipped: true,
      skipReason: describeUnavailable("xcodebuild", outcome),
      unavailable: true,
      output: ""
    };
  }
  const output = truncateTrimmed(tailOutput(result.stdout, result.stderr), OUTPUT_MAX_CHARS);
  return {
    check,
    success: result.code === 0,
    output: output || (result.code === 0 ? "Build succeeded." : "Xcode build failed.")
  };
}

function xcodeProjectNames(workspaceRoot: string): { names: string[]; truncated: boolean } {
  try {
    const entries = readdirSync(workspaceRoot, { withFileTypes: true });
    const workspaces = entries
      .filter((entry) => entry.isDirectory() && entry.name.endsWith(".xcworkspace"))
      .map((entry) => entry.name);
    const projects =
      workspaces.length > 0
        ? workspaces
        : entries
            .filter((entry) => entry.isDirectory() && entry.name.endsWith(".xcodeproj"))
            .map((entry) => entry.name);
    return { names: projects.slice(0, 4), truncated: projects.length > 4 };
  } catch {
    return { names: [], truncated: false };
  }
}
