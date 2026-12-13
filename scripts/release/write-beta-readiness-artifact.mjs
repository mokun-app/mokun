import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeCiGatesArtifact } from "./ci-gates.mjs";

export function mergeQualityEvidence(readiness, qualityEvidence) {
  return {
    ...readiness,
    qualityEvidence
  };
}

/** Each checklist item passes only when the matching producer receipts passed. */
export function readinessChecklist(ciGates) {
  const passed = (...ids) =>
    ids.every((id) => ciGates.gates.find((gate) => gate.id === id)?.status === "pass");
  return [
    {
      id: "contracts",
      title: "Contracts aligned",
      pass: passed("node-check", "swift-macos", "swift-companion")
    },
    {
      id: "test-matrix",
      title: "Test matrix green",
      pass: passed("node-check", "swift-macos", "swift-gui-kit", "swift-companion")
    },
    {
      id: "packaging",
      title: "Packaging validated",
      pass: passed("node-build", "swift-macos", "bundle-freshness")
    },
    // Configuration validation permits an explicitly unsigned beta; it is not signature verification.
    { id: "signing", title: "Signing configured", pass: passed("signing-config") }
  ];
}

export async function writeBetaReadinessArtifact(options = {}) {
  const workspaceRoot = options.workspaceRoot ?? process.cwd();
  const artifactsDir = path.join(workspaceRoot, "artifacts");
  const artifactPath = path.join(artifactsDir, "beta-readiness.json");
  const qualityPath = path.join(artifactsDir, "code-quality-evidence.json");
  const env = options.env ?? process.env;
  const ciGates = await writeCiGatesArtifact({ workspaceRoot, env });
  const checklist = readinessChecklist(ciGates);
  const checklistPass = checklist.every((item) => item.pass);
  const qualityEvidence = JSON.parse(await readFile(qualityPath, "utf8"));
  const artifact = {
    ...mergeQualityEvidence({ pass: checklistPass, checklistPass, checklist }, qualityEvidence),
    ciGates
  };

  await mkdir(artifactsDir, { recursive: true });
  await Promise.all([
    writeFile(artifactPath, `${JSON.stringify(artifact, null, 2)}\n`, "utf8"),
    writeFile(
      path.join(artifactsDir, "ci-gates.json"),
      `${JSON.stringify(ciGates, null, 2)}\n`,
      "utf8"
    )
  ]);
  return artifactPath;
}

async function main() {
  const artifactPath = await writeBetaReadinessArtifact();
  console.log(`Wrote ${artifactPath}`);
  const artifact = JSON.parse(await readFile(artifactPath, "utf8"));
  if (!artifact.pass || !artifact.ciGates.summary.pass) process.exitCode = 1;
}

const entryPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (entryPath && fileURLToPath(import.meta.url) === entryPath) {
  await main();
}
