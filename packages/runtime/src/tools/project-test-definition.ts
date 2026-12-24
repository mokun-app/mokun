/**
 * Whether tests that cannot run here are a fact about this machine or about the
 * work. The work's: the chat changed what defines the test run and no test has
 * run that definition since, or the test script's program is a dependency of
 * the project that is not installed. The pending definition is recorded in the
 * workspace evidence ledger, so it holds across runs until a test run happens.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { EvidenceLedger, hashEvidenceValue } from "../agent/evidence/evidence-ledger.js";
import { WorkspaceEvidenceStore } from "../agent/evidence/workspace-evidence-store.js";
import { INSTRUCTION_BASENAMES, loadProjectCheckCommands } from "../agent/project-instructions.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { PROJECT_MANIFEST_FILES } from "./project-scope.js";
import {
  binaryOnPath,
  followScriptHandoff,
  resolveNodeBin,
  simpleScriptProgram
} from "./project-test-resolve.js";
import type { VerifyBaselineRunner } from "./project-verify-baseline.js";
import { readPackageManifest } from "./project-tooling-probe.js";
import { MAX_SCANNED_FILE_BYTES } from "./workspace-scan-utils.js";

/** Files that hold nothing but how tests run. */
const TEST_CONFIG_FILES = ["pytest.ini", "tox.ini", ".rspec", "Rakefile", "phpunit.xml"];
/** Manifests whose test settings are sections of their own. */
const SECTIONED_MANIFESTS = ["pyproject.toml", "setup.cfg"];
const PYTEST_SECTION = /^\[\[?tool[.:]pytest/;
/** Ledger check id of the record that a test definition has, or has not, run. */
const DEFINITION_CHECK_ID = "test_definition";

function readSmallFile(file: string): string | null {
  try {
    const info = statSync(file);
    return info.isFile() && info.size <= MAX_SCANNED_FILE_BYTES ? readFileSync(file, "utf8") : null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      noteSuppressedError("project-test-definition.read", error, "probe");
    }
    return null;
  }
}

function manifestScripts(root: string): Record<string, unknown> {
  const read = readPackageManifest(root);
  const scripts = read.status === "ok" ? read.pkg.scripts : undefined;
  return scripts && typeof scripts === "object" ? scripts : {};
}

/** The package's test scripts, hooks included, each followed to the script that does the work. */
function testScripts(root: string): string[] {
  const scripts = manifestScripts(root);
  return ["pretest", "test", "posttest"].map((name) => followScriptHandoff(scripts, name).body);
}

/** Workspace files the test scripts name. */
function scriptFiles(root: string, bodies: readonly string[]): string[] {
  return bodies
    .flatMap((body) => body.split(/\s+/))
    .map((token) => token.replace(/^\.\//, ""))
    .filter((token) => token && !path.isAbsolute(token) && !token.split("/").includes(".."))
    .filter((token) => existsSync(path.join(root, token)));
}

function pytestSections(text: string): string[] {
  let inside = false;
  return text.split("\n").filter((line) => {
    if (line.startsWith("[")) inside = PYTEST_SECTION.test(line);
    return inside && line.trim() !== "";
  });
}

/** Everything of the project that says how its tests run; a new dependency changes none of it. */
export function testDefinition(root: string): string {
  const scripts = testScripts(root);
  const read = (rel: string): string | null => readSmallFile(path.join(root, rel));
  return JSON.stringify({
    scripts,
    files: [...scriptFiles(root, scripts), ...TEST_CONFIG_FILES].map((rel) => [rel, read(rel)]),
    sections: SECTIONED_MANIFESTS.map((rel) => pytestSections(read(rel) ?? "")),
    declared: loadProjectCheckCommands(root)
  });
}

/** Without a tree to compare with: whether the run wrote any file a definition can live in. */
function wroteADefiningFile(root: string, written: readonly string[]): boolean {
  const named = new Set(scriptFiles(root, testScripts(root)));
  const names = new Set<string>([
    ...PROJECT_MANIFEST_FILES,
    ...TEST_CONFIG_FILES,
    "setup.cfg",
    ...(loadProjectCheckCommands(root).length > 0 ? INSTRUCTION_BASENAMES : [])
  ]);
  return written.some((file) => named.has(file) || names.has(path.basename(file)));
}

async function changedByThisRun(
  root: string,
  writtenFiles: readonly string[],
  baseline: VerifyBaselineRunner | undefined
): Promise<boolean> {
  const written = writtenFiles.map((file) =>
    (path.isAbsolute(file) ? path.relative(root, file) : file).replace(/^\.\//, "")
  );
  if (written.length === 0) return false;
  const before = await baseline?.(
    (tree) => Promise.resolve(testDefinition(tree)),
    "test-definition"
  );
  return before ? before.raw !== testDefinition(root) : wroteADefiningFile(root, written);
}

/** Whether the script's program is one the project declares and has not installed. */
async function missesADependency(root: string): Promise<boolean> {
  const read = readPackageManifest(root);
  if (read.status !== "ok") return false;
  const program = simpleScriptProgram(followScriptHandoff(manifestScripts(root), "test").body);
  const declared = { ...read.pkg.dependencies, ...read.pkg.devDependencies };
  if (!program || !(program in declared)) return false;
  return !(resolveNodeBin(root, program) ?? (await binaryOnPath(program)));
}

export interface UnrunTestFacts {
  workspaceRoot: string;
  /** `ran`: the test check executed; `unrun`: it could not. */
  tests: "ran" | "unrun";
  writtenFiles: readonly string[];
  baseline?: VerifyBaselineRunner | undefined;
}

export interface UnrunTestVerdict {
  /** The chat changed the test definition and it has not run yet. */
  definitionPending: boolean;
  /** Unrun for a reason of this machine alone. */
  machines: boolean;
}

/** Judges a test check and keeps the ledger's note of a definition still waiting for its first run. */
export async function judgeUnrunTests(facts: UnrunTestFacts): Promise<UnrunTestVerdict> {
  const root = facts.workspaceRoot;
  const store = new WorkspaceEvidenceStore(root);
  const ledger = new EvidenceLedger();
  await store.loadInto(ledger);
  const definition = hashEvidenceValue(testDefinition(root));
  const latest = ledger
    .all()
    .filter((r) => r.checkId === DEFINITION_CHECK_ID && r.identity.checkArgsHash === definition)
    .at(-1);
  let pending = latest?.outcome === "unknown";
  const changed =
    facts.tests === "unrun" &&
    !pending &&
    (await changedByThisRun(root, facts.writtenFiles, facts.baseline));
  if (changed || (pending && facts.tests === "ran")) {
    const note = new EvidenceLedger();
    note.append({
      checkId: DEFINITION_CHECK_ID,
      checkVersion: "1",
      subject: [],
      outcome: changed ? "unknown" : "pass",
      summary: changed ? "Test definition changed, not run yet." : "Test definition ran.",
      identity: { subjectHashes: {}, checkArgsHash: definition, epoch: DEFINITION_CHECK_ID }
    });
    await store.save(note);
    pending = changed;
  }
  return {
    definitionPending: pending,
    machines: facts.tests === "unrun" && !pending && !(await missesADependency(root))
  };
}
