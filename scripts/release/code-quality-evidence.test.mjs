import { execFileSync } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildCodeQualityEvidence,
  renderCodeQualityEvidenceMarkdown
} from "./code-quality-evidence-core.mjs";
import { compareEvidenceText } from "./code-quality-evidence-utils.mjs";
import { generateCodeQualityEvidence } from "./code-quality-evidence.mjs";
import { mergeQualityEvidence } from "./write-beta-readiness-artifact.mjs";
import { makeTempDir } from "@mokun/core/test-support";

const thresholds = { smellAtOrAbove: 400, errorAtOrAbove: 650 };
const countLines = (content) => (content ? content.split(/\r?\n/).length : 0);

function evidence(files, overrides = {}) {
  return buildCodeQualityEvidence({
    files,
    trackedPaths: overrides.trackedPaths,
    source: overrides.source ?? { kind: "git-commit", commit: "abc123" },
    thresholds,
    countLines,
    repository: { commit: "abc123", dirty: false, trackedFileCount: files.length },
    environment: { node: "test" },
    generatedAt: overrides.generatedAt ?? "2026-08-31T00:00:00.000Z",
    history: overrides.history ?? {
      requestedWindowCommits: 2,
      windowCommits: 2,
      completeWindow: true,
      fileChanges: [],
      topChangedFiles: []
    },
    unknown: overrides.unknown ?? []
  });
}

function runGit(workspaceRoot, args) {
  return execFileSync("git", args, { cwd: workspaceRoot, encoding: "utf8" }).trim();
}

async function createSnapshotFixture() {
  const workspaceRoot = await makeTempDir("mokun-quality-evidence-");
  const sourceDir = path.join(workspaceRoot, "packages/runtime/src");
  await mkdir(sourceDir, { recursive: true });
  runGit(workspaceRoot, ["init"]);
  await writeFile(path.join(sourceDir, "sample.ts"), "export const snapshot = 'committed';\n");
  runGit(workspaceRoot, ["add", "packages/runtime/src/sample.ts"]);
  runGit(workspaceRoot, [
    "-c",
    "user.name=Mokun Test",
    "-c",
    "user.email=test@mokun.invalid",
    "commit",
    "-m",
    "fixture"
  ]);
  return { workspaceRoot, commit: runGit(workspaceRoot, ["rev-parse", "HEAD"]) };
}

const runtimeQuality = {
  GOD_FILE_SMELL_LINES: 400,
  GOD_FILE_ERROR_LINES: 650,
  countLines
};

const testEnvironment = { node: "test" };

describe("code quality evidence", () => {
  it("uses canonical thresholds and classifies product, test, and fixture files", () => {
    const product = Array.from(
      { length: 400 },
      (_, index) => `export const n${index} = ${index};`
    ).join("\n");
    const test = Array.from({ length: 650 }, (_, index) => `const t${index} = ${index};`).join(
      "\n"
    );
    const result = evidence([
      { path: "packages/runtime/src/z.ts", content: product },
      { path: "packages/runtime/src/z.test.ts", content: test },
      { path: "packages/swift-gui/Mokun/Fixtures/Sample.swift", content: "let sample = 1\n" }
    ]);

    expect(result.structure.thresholds).toEqual(thresholds);
    expect(result.structure.areas.runtime.product).toMatchObject({
      files: 1,
      atOrAbove400: 1,
      atOrAbove650: 0
    });
    expect(result.structure.areas.runtime.test).toMatchObject({
      files: 1,
      atOrAbove650: 1
    });
    expect(result.structure.areas["swift-gui"].fixture.files).toBe(1);
  });

  it("inventories type holes, catches, Swift try candidates, and package boundaries", () => {
    const result = evidence([
      {
        path: "packages/runtime/src/a.ts",
        content:
          'import { x } from "@mokun/runtime";\nexport const value: any = x;\ntry {} catch {}\n'
      },
      {
        path: "packages/runtime/src/a.test.ts",
        content: "test.only('x', () => { const value = {} as any; });\n"
      },
      {
        path: "packages/host/src/a.ts",
        content: 'import { x } from "../../runtime/src/x.js";\nvoid x;\n'
      },
      {
        path: "packages/swift-gui/Mokun/Store.swift",
        content: "func save() { try? persist() }\n"
      }
    ]);

    expect(result.boundaries.runtimeInternalBarrelImports).toHaveLength(1);
    expect(result.boundaries.cliDeepRuntimeImports).toHaveLength(1);
    expect(result.typesAndLint.explicitAny).toMatchObject({ product: 1, test: 1 });
    expect(result.errors.unexplainedEmptyCatches.product).toBe(1);
    expect(result.swift.tryOptionalCandidates.product).toBe(1);
    expect(result.testsAndCoverage.typescript.only).toBe(1);
  });

  it("separates broken relative links from private tracker references", () => {
    const result = evidence([
      {
        path: "README.md",
        content:
          "[exists](docs/Guide.md) [missing](docs/Missing.md) [private](docs/tracker/Private.md)\n"
      },
      { path: "docs/Guide.md", content: "# Guide\n" }
    ]);

    expect(result.docs.brokenRelativeLinks.map((entry) => entry.target)).toEqual([
      "docs/Missing.md"
    ]);
    expect(result.docs.privateTrackerReferences.map((entry) => entry.target)).toEqual([
      "docs/tracker/Private.md"
    ]);
  });

  it("uses the full commit path set when checking Markdown links", () => {
    const result = evidence(
      [{ path: "README.md", content: "[license](LICENSE) [missing](missing.txt)\n" }],
      { trackedPaths: ["README.md", "LICENSE"] }
    );

    expect(result.docs.brokenRelativeLinks.map((entry) => entry.target)).toEqual(["missing.txt"]);
  });

  it("uses locale-independent code-unit ordering", () => {
    expect(["ä", "a", "Z"].sort(compareEvidenceText)).toEqual(["Z", "a", "ä"]);
  });

  it("records open dependency ranges and keeps the metrics hash deterministic", () => {
    const files = [
      {
        path: "package.json",
        content: JSON.stringify({ dependencies: { exact: "1.2.3", open: "^2.0.0" } })
      },
      { path: "packages/core/src/b.ts", content: "export const b = 1;\n" }
    ];
    const first = evidence(files, { generatedAt: "2026-08-31T00:00:00.000Z" });
    const second = evidence([...files].reverse(), { generatedAt: "2026-09-01T00:00:00.000Z" });

    expect(first.dependencies.openDirectRanges).toEqual([
      { file: "package.json", group: "dependencies", name: "open", version: "^2.0.0" }
    ]);
    expect(second.metricsSha256).toBe(first.metricsSha256);
    expect(renderCodeQualityEvidenceMarkdown(first)).toContain(first.metricsSha256);
  });

  it("reads paths, contents, and history from one commit snapshot", async () => {
    const { workspaceRoot, commit } = await createSnapshotFixture();
    try {
      const first = await generateCodeQualityEvidence({
        workspaceRoot,
        revision: commit,
        runtimeQuality,
        environment: testEnvironment,
        generatedAt: "2026-08-31T00:00:00.000Z"
      });

      await writeFile(
        path.join(workspaceRoot, "packages/runtime/src/sample.ts"),
        "export const snapshot: any = 'dirty';\n"
      );
      await writeFile(
        path.join(workspaceRoot, "packages/runtime/src/untracked.ts"),
        "export const ignored: any = true;\n"
      );

      const dirty = await generateCodeQualityEvidence({
        workspaceRoot,
        revision: commit,
        runtimeQuality,
        environment: testEnvironment,
        generatedAt: "2026-09-01T00:00:00.000Z"
      });

      expect(dirty.schemaVersion).toBe(2);
      expect(dirty.commit).toBe(commit);
      expect(dirty.inputs.source).toEqual({
        kind: "git-commit",
        commit,
        history: { requestedCommits: 200, availableCommits: 1, oldestCommit: commit }
      });
      expect(dirty.repository).toMatchObject({ dirty: true, trackedFileCount: 1 });
      expect(dirty.typesAndLint.explicitAny.product).toBe(0);
      expect(dirty.history).toMatchObject({ windowCommits: 1, oldestCommit: commit });
      expect(dirty.metricsSha256).toBe(first.metricsSha256);
    } finally {
      await rm(workspaceRoot, { recursive: true, force: true });
    }
  });

  it("embeds quality evidence without changing existing readiness fields", () => {
    const readiness = { summary: { pass: true }, checklist: { pass: true } };
    const qualityEvidence = {
      schemaVersion: 2,
      mode: "observe",
      inputs: { source: { kind: "git-commit", commit: "abc123" } }
    };

    expect(mergeQualityEvidence(readiness, qualityEvidence)).toEqual({
      ...readiness,
      qualityEvidence
    });
  });
});
