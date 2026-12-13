import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildCodeQualityEvidence,
  renderCodeQualityEvidenceMarkdown,
  shouldLoadTrackedPath
} from "./code-quality-evidence-core.mjs";
import { compareEvidenceText } from "./code-quality-evidence-utils.mjs";

const HISTORY_WINDOW_COMMITS = 200;

export async function generateCodeQualityEvidence(options = {}) {
  const workspaceRoot = options.workspaceRoot ?? process.cwd();
  const runtimeQuality = options.runtimeQuality ?? (await import("@mokun/runtime"));
  const commit = resolveCommit(workspaceRoot, options.revision ?? "HEAD");
  const trackedPaths = readCommitPaths(workspaceRoot, commit);
  const loadPaths = trackedPaths.filter(shouldLoadTrackedPath);
  const files = readCommitFiles(workspaceRoot, commit, loadPaths);
  const history = readHistory(workspaceRoot, trackedPaths, commit);
  const repository = {
    commit,
    dirty: git(workspaceRoot, ["status", "--porcelain"]).trim().length > 0,
    trackedFileCount: trackedPaths.length
  };
  const environment = options.environment ?? readEnvironment(workspaceRoot, runtimeQuality);
  const unknown = [
    {
      id: "flake-rate",
      reason:
        "Flake rate requires repeated persisted test runs; static source evidence cannot infer it. Quarantine register: scripts/release/flake-quarantine.json."
    },
    ...(history.completeWindow
      ? []
      : [
          {
            id: "history-window",
            reason: `Only ${history.windowCommits}/${HISTORY_WINDOW_COMMITS} requested commits are available; churn remains descriptive until CI checkout depth is pinned.`
          }
        ])
  ];

  return buildCodeQualityEvidence({
    files,
    trackedPaths,
    source: {
      kind: "git-commit",
      commit,
      history: {
        requestedCommits: HISTORY_WINDOW_COMMITS,
        availableCommits: history.windowCommits,
        oldestCommit: history.oldestCommit
      }
    },
    thresholds: {
      smellAtOrAbove: runtimeQuality.GOD_FILE_SMELL_LINES,
      errorAtOrAbove: runtimeQuality.GOD_FILE_ERROR_LINES
    },
    countLines: runtimeQuality.countLines,
    repository,
    environment,
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    history,
    unknown
  });
}

export async function writeCodeQualityEvidence(options = {}) {
  const workspaceRoot = options.workspaceRoot ?? process.cwd();
  const artifactsDir = path.join(workspaceRoot, "artifacts");
  const evidence = await generateCodeQualityEvidence({ ...options, workspaceRoot });
  const jsonPath = path.join(artifactsDir, "code-quality-evidence.json");
  const markdownPath = path.join(artifactsDir, "code-quality-evidence.md");
  await mkdir(artifactsDir, { recursive: true });
  await Promise.all([
    writeFile(jsonPath, `${JSON.stringify(evidence, null, 2)}\n`, "utf8"),
    writeFile(markdownPath, renderCodeQualityEvidenceMarkdown(evidence), "utf8")
  ]);
  return { evidence, jsonPath, markdownPath };
}

function resolveCommit(workspaceRoot, revision) {
  return git(workspaceRoot, ["rev-parse", `${revision}^{commit}`]).trim();
}

function readCommitPaths(workspaceRoot, commit) {
  return git(workspaceRoot, ["ls-tree", "-r", "--name-only", "-z", commit])
    .split("\0")
    .filter(Boolean)
    .map((filePath) => filePath.replace(/\\/g, "/"))
    .sort(compareEvidenceText);
}

function readCommitFiles(workspaceRoot, commit, filePaths) {
  if (filePaths.length === 0) return [];
  const output = execFileSync("git", ["cat-file", "--batch"], {
    cwd: workspaceRoot,
    input: `${filePaths.map((filePath) => `${commit}:${filePath}`).join("\n")}\n`,
    maxBuffer: 128 * 1024 * 1024
  });
  let offset = 0;
  return filePaths.map((filePath) => {
    const headerEnd = output.indexOf(10, offset);
    if (headerEnd < 0) throw new Error(`Missing git cat-file header for ${filePath}`);
    const header = output.subarray(offset, headerEnd).toString("utf8");
    const match = /^[0-9a-f]+ blob (\d+)$/.exec(header);
    if (!match) throw new Error(`Unexpected git cat-file header for ${filePath}: ${header}`);
    const size = Number.parseInt(match[1], 10);
    const contentStart = headerEnd + 1;
    const contentEnd = contentStart + size;
    if (contentEnd >= output.length || output[contentEnd] !== 10) {
      throw new Error(`Truncated git cat-file output for ${filePath}`);
    }
    offset = contentEnd + 1;
    return { path: filePath, content: output.subarray(contentStart, contentEnd).toString("utf8") };
  });
}

function readHistory(workspaceRoot, trackedPaths, commit) {
  const commits = git(workspaceRoot, ["rev-list", `--max-count=${HISTORY_WINDOW_COMMITS}`, commit])
    .split(/\r?\n/)
    .filter(Boolean);
  const relevantRoots = ["packages", "scripts/release"];
  const output = git(workspaceRoot, [
    "show",
    "--pretty=format:",
    "--name-only",
    "--no-renames",
    ...commits,
    "--",
    ...relevantRoots
  ]);
  const tracked = new Set(trackedPaths);
  const changes = new Map();
  for (const raw of output.split(/\r?\n/)) {
    const filePath = raw.replace(/\\/g, "/").trim();
    if (!filePath || !tracked.has(filePath)) continue;
    changes.set(filePath, (changes.get(filePath) ?? 0) + 1);
  }
  const fileChanges = [...changes]
    .map(([filePath, count]) => ({ path: filePath, changes: count }))
    .sort((a, b) => b.changes - a.changes || compareEvidenceText(a.path, b.path));
  return {
    requestedWindowCommits: HISTORY_WINDOW_COMMITS,
    windowCommits: commits.length,
    oldestCommit: commits.at(-1) ?? commit,
    completeWindow: commits.length === HISTORY_WINDOW_COMMITS,
    fileChanges,
    topChangedFiles: fileChanges.slice(0, 50)
  };
}

function readEnvironment(workspaceRoot, runtimeQuality) {
  return {
    node: process.version,
    npm: commandVersion("npm", ["--version"], workspaceRoot),
    typescript: commandVersion(
      "node",
      ["-e", "console.log(require('typescript').version)"],
      workspaceRoot
    ),
    vitest: readPackageVersion(workspaceRoot, "node_modules/vitest/package.json"),
    swift: commandVersion("swift", ["--version"], workspaceRoot),
    xcode: commandVersion("xcodebuild", ["-version"], workspaceRoot),
    qualityOwner: {
      smellAtOrAbove: runtimeQuality.GOD_FILE_SMELL_LINES,
      errorAtOrAbove: runtimeQuality.GOD_FILE_ERROR_LINES
    }
  };
}

function readPackageVersion(workspaceRoot, relativePath) {
  try {
    const raw = execFileSync("node", ["-e", `console.log(require('./${relativePath}').version)`], {
      cwd: workspaceRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    });
    return raw.trim();
  } catch {
    return "unknown";
  }
}

function commandVersion(command, args, cwd) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"]
  });
  if (result.status !== 0) return "unknown";
  return String(result.stdout).trim().replace(/\r?\n/g, " | ");
}

function git(workspaceRoot, args) {
  return execFileSync("git", args, {
    cwd: workspaceRoot,
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024
  });
}

async function main() {
  const { jsonPath, markdownPath, evidence } = await writeCodeQualityEvidence();
  console.log(`Wrote ${jsonPath}`);
  console.log(`Wrote ${markdownPath}`);
  console.log(`Metrics SHA-256: ${evidence.metricsSha256}`);
}

const entryPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (entryPath && fileURLToPath(import.meta.url) === entryPath) {
  await main();
}
