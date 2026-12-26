/**
 * Whether tests that cannot run here are a fact about this machine or about the
 * work. The work's: the test definition was changed and no test has run it
 * since, or the test script's program is a dependency of the project that is
 * not installed. The pending definition is noted in the workspace evidence
 * ledger, so like all evidence it is a fact about the project's tree: it holds
 * for every chat until a test run happens.
 */
import { readFileSync, statSync } from "node:fs";
import path from "node:path";

import { EvidenceLedger, hashEvidenceValue } from "../agent/evidence/evidence-ledger.js";
import { WorkspaceEvidenceStore } from "../agent/evidence/workspace-evidence-store.js";
import {
  extractAgentsMdCheckCommands,
  loadProjectCheckCommands
} from "./project-check-commands.js";
import { INSTRUCTION_BASENAMES } from "./project-instruction-files.js";
import type { EvidenceRecord } from "../agent/evidence/types.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { followScriptHandoff, simpleScriptProgram } from "./project-test-resolve.js";
import { binaryOnPath, resolveNodeBin } from "./project-test-binaries.js";
import type { VerifyBaselineRunner } from "./project-verify-baseline.js";
import { readPackageManifest } from "./project-tooling-probe.js";
import { MAX_SCANNED_FILE_BYTES } from "../workspace/workspace-scan-utils.js";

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

/** The text of a workspace file, null where there is none. */
type TextOf = (rel: string) => string | null;

function diskText(root: string): TextOf {
  return (rel) => readSmallFile(path.join(root, rel));
}

function manifestScripts(textOf: TextOf): Record<string, unknown> {
  try {
    const manifest: unknown = JSON.parse(textOf("package.json") ?? "{}");
    const scripts = (manifest as { scripts?: unknown } | null)?.scripts;
    return scripts && typeof scripts === "object" ? (scripts as Record<string, unknown>) : {};
  } catch (error) {
    noteSuppressedError("project-test-definition.manifest", error, "probe");
    return {};
  }
}

/** The package's test scripts, hooks included, each followed to the script that does the work. */
function testScripts(textOf: TextOf): string[] {
  const scripts = manifestScripts(textOf);
  return ["pretest", "test", "posttest"].map((name) => followScriptHandoff(scripts, name).body);
}

/** Workspace files the test scripts name. */
function scriptFiles(textOf: TextOf, bodies: readonly string[]): string[] {
  return bodies
    .flatMap((body) => body.split(/\s+/))
    .map((token) => token.replace(/^\.\//, ""))
    .filter((token) => token && !path.isAbsolute(token) && !token.split("/").includes(".."))
    .filter((token) => textOf(token) !== null);
}

function pytestSections(text: string): string[] {
  let inside = false;
  return text.split("\n").filter((line) => {
    if (line.startsWith("[")) inside = PYTEST_SECTION.test(line);
    return inside && line.trim() !== "";
  });
}

/** The check commands the project's instructions declare. */
function declaredChecks(root: string, textOf: TextOf): string[] {
  for (const name of INSTRUCTION_BASENAMES) {
    const text = textOf(name);
    if (text !== null) return extractAgentsMdCheckCommands(text);
  }
  return loadProjectCheckCommands(root);
}

/** Everything of the project that says how its tests run; a new dependency changes none of it. */
export function testDefinition(root: string, textOf: TextOf = diskText(root)): string {
  const scripts = testScripts(textOf);
  return JSON.stringify({
    scripts,
    files: [...scriptFiles(textOf, scripts), ...TEST_CONFIG_FILES].map((rel) => [rel, textOf(rel)]),
    sections: SECTIONED_MANIFESTS.map((rel) => pytestSections(textOf(rel) ?? "")),
    declared: declaredChecks(root, textOf)
  });
}

function latestNote(
  records: readonly EvidenceRecord[],
  definition: string
): EvidenceRecord | undefined {
  return records
    .filter((r) => r.checkId === DEFINITION_CHECK_ID && r.identity.checkArgsHash === definition)
    .at(-1);
}

/** Whether the definition as it is on disk was changed and no test has run it. */
export function testDefinitionPending(records: readonly EvidenceRecord[], root: string): boolean {
  return latestNote(records, hashEvidenceValue(testDefinition(root)))?.outcome === "unknown";
}

async function storedRecords(store: WorkspaceEvidenceStore): Promise<readonly EvidenceRecord[]> {
  const ledger = new EvidenceLedger();
  await store.loadInto(ledger);
  return ledger.all();
}

/** Appends the note to `ledger` and saves it; records of one file merge by id. */
async function saveNote(
  store: WorkspaceEvidenceStore,
  ledger: EvidenceLedger,
  definition: string,
  outcome: "unknown" | "pass"
): Promise<void> {
  const record = ledger.append({
    checkId: DEFINITION_CHECK_ID,
    checkVersion: "1",
    subject: [],
    outcome,
    summary: outcome === "pass" ? "Test definition ran." : "Test definition changed, not run yet.",
    identity: { subjectHashes: {}, checkArgsHash: definition, epoch: DEFINITION_CHECK_ID }
  });
  const note = new EvidenceLedger();
  note.append(record);
  await store.save(note);
}

export interface WrittenTestDefinitionFacts {
  workspaceRoot: string;
  /** Workspace-relative or absolute paths the run wrote. */
  writtenFiles: readonly string[];
  /** A written file before the run: null when it did not exist, undefined when that is not known. */
  preImage: (rel: string) => string | null | undefined;
  /** The run's ledger; the note joins it and the workspace store. */
  ledger: EvidenceLedger;
}

/**
 * Notes at write time that the run changed how the tests run, so the note does
 * not depend on the run verifying. A file that can hold a definition and has no
 * known earlier text counts as a change.
 */
export async function noteWrittenTestDefinition(facts: WrittenTestDefinitionFacts): Promise<void> {
  const root = facts.workspaceRoot;
  const written = new Set(
    facts.writtenFiles.map((file) =>
      (path.isAbsolute(file) ? path.relative(root, file) : file).replace(/^\.\//, "")
    )
  );
  if (written.size === 0) return;
  const disk = diskText(root);
  const defining = new Set<string>([
    "package.json",
    ...TEST_CONFIG_FILES,
    ...SECTIONED_MANIFESTS,
    ...INSTRUCTION_BASENAMES,
    ...scriptFiles(disk, testScripts(disk))
  ]);
  const candidates = [...written].filter((rel) => defining.has(rel));
  if (candidates.length === 0) return;
  const earlier = new Map(candidates.map((rel) => [rel, facts.preImage(rel)]));
  const before: TextOf = (rel) => (earlier.has(rel) ? (earlier.get(rel) ?? null) : disk(rel));
  const now = testDefinition(root);
  const unknown = [...earlier.values()].includes(undefined);
  if (!unknown && testDefinition(root, before) === now) return;
  const store = new WorkspaceEvidenceStore(root);
  const definition = hashEvidenceValue(now);
  if (latestNote(await storedRecords(store), definition)) return;
  await saveNote(store, facts.ledger, definition, "unknown");
}

/** Whether the script's program is one the project declares and has not installed. */
async function missesADependency(root: string): Promise<boolean> {
  const read = readPackageManifest(root);
  if (read.status !== "ok") return false;
  const body = followScriptHandoff(manifestScripts(diskText(root)), "test").body;
  const program = simpleScriptProgram(body);
  const declared = { ...read.pkg.dependencies, ...read.pkg.devDependencies };
  if (!program || !(program in declared)) return false;
  return !(resolveNodeBin(root, program) ?? (await binaryOnPath(program)));
}

export interface UnrunTestFacts {
  workspaceRoot: string;
  /** `ran`: the test check executed; `unrun`: it could not. */
  tests: "ran" | "unrun";
  writtenFiles: readonly string[];
  /** The tree before the run, where one can be rebuilt (writes the note has not seen yet). */
  baseline?: VerifyBaselineRunner | undefined;
}

export interface UnrunTestVerdict {
  /** The test definition was changed and has not run yet. */
  definitionPending: boolean;
  /** Unrun for a reason of this machine alone. */
  machines: boolean;
}

async function changedSinceBaseline(facts: UnrunTestFacts): Promise<boolean> {
  if (facts.writtenFiles.length === 0) return false;
  const before = await facts.baseline?.(
    (tree) => Promise.resolve(testDefinition(tree)),
    "test-definition"
  );
  return (
    before !== undefined && before !== null && before.raw !== testDefinition(facts.workspaceRoot)
  );
}

/** Judges a test check and keeps the note of which definition has run. */
export async function judgeUnrunTests(facts: UnrunTestFacts): Promise<UnrunTestVerdict> {
  const root = facts.workspaceRoot;
  const store = new WorkspaceEvidenceStore(root);
  const definition = hashEvidenceValue(testDefinition(root));
  const latest = latestNote(await storedRecords(store), definition);
  if (facts.tests === "ran") {
    if (latest?.outcome !== "pass") await saveNote(store, new EvidenceLedger(), definition, "pass");
    return { definitionPending: false, machines: false };
  }
  let pending = latest?.outcome === "unknown";
  if (!latest && (await changedSinceBaseline(facts))) {
    await saveNote(store, new EvidenceLedger(), definition, "unknown");
    pending = true;
  }
  return { definitionPending: pending, machines: !pending && !(await missesADependency(root)) };
}
