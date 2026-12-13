import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { writeCiGatesArtifact } from "./ci-gates.mjs";

const workspaceRoot = process.cwd();
const artifactsDir = path.join(workspaceRoot, "artifacts");
const manifestPath = path.join(artifactsDir, "release-manifest.json");

const now = new Date();
const evidence = await writeCiGatesArtifact({ workspaceRoot });
let readiness;
try {
  readiness = JSON.parse(await readFile(path.join(artifactsDir, "beta-readiness.json"), "utf8"));
} catch {
  readiness = null;
}
const checklistVerified =
  readiness?.ciGates?.candidate === evidence.candidate && readiness.checklistPass === true;
const manifest = {
  schemaVersion: "1.1.0",
  generatedAt: now.toISOString(),
  releaseChannel: process.env.MOKUN_RELEASE_CHANNEL ?? "beta",
  git: {
    commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    candidate: evidence.candidate,
    branch: process.env.GIT_BRANCH ?? "unknown"
  },
  artifacts: {
    macos: {
      signed: null,
      notarized: null,
      checksumSha256: null,
      status: "not_verified",
      detail: "No artifact signature/notarization/hash producer has been supplied."
    },
    windows: {
      signed: null,
      checksumSha256: null,
      status: "not_applicable",
      detail: "This release workflow targets macOS."
    }
  },
  verification: {
    checkPipelinePassed: evidence.gates.find((gate) => gate.id === "node-check")?.status === "pass",
    releaseChecklistPassed: checklistVerified,
    releaseChecklistStatus: checklistVerified ? "pass" : "not_verified",
    ciGatesPassed: evidence.summary.pass
  }
};

await mkdir(artifactsDir, { recursive: true });
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

console.log(`Wrote ${manifestPath}`);
