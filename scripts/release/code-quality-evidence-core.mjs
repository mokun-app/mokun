import { createHash } from "node:crypto";
import {
  scanCodeQualityDependencyRanges,
  scanCodeQualityMarkdownLinks
} from "./code-quality-repo-evidence.mjs";
import {
  buildEvidenceInboundCentrality,
  buildStaticTestEvidence,
  classifyEvidenceCodePath,
  scanCodeQualitySources
} from "./code-quality-source-evidence.mjs";
import {
  compareEvidenceText,
  normalizeEvidencePath,
  stableEvidenceJson
} from "./code-quality-evidence-utils.mjs";

const CODE_EXT_RE = /\.(?:[cm]?[jt]sx?|swift)$/i;

export const QUALITY_EVIDENCE_SCHEMA_VERSION = 2;

export function shouldLoadTrackedPath(filePath) {
  const rel = normalizeEvidencePath(filePath);
  if (CODE_EXT_RE.test(rel)) return true;
  if (/\.md$/i.test(rel)) return true;
  if (/(?:^|\/)package(?:-lock)?\.json$/i.test(rel)) return true;
  if (rel === ".github/workflows/release-readiness.yml") return true;
  return rel === "tsconfig.base.json" || rel === "eslint.config.mjs" || rel === "vitest.config.ts";
}

export function buildCodeQualityEvidence(input) {
  const files = [...input.files]
    .map((file) => ({ path: normalizeEvidencePath(file.path), content: file.content }))
    .sort((a, b) => compareEvidenceText(a.path, b.path));
  const trackedPaths = (input.trackedPaths ?? files.map((file) => file.path)).map(
    normalizeEvidencePath
  );
  const structure = buildStructure(files, input.thresholds, input.countLines, input.history);
  const sourceEvidence = scanCodeQualitySources(files);
  const docs = scanCodeQualityMarkdownLinks(files, trackedPaths);
  const dependencies = scanCodeQualityDependencyRanges(files);
  const testsAndCoverage = buildStaticTestEvidence(files, sourceEvidence.testStats);
  const history = buildHistoryEvidence(input.history);
  const unknown = [...(input.unknown ?? [])].sort((a, b) => compareEvidenceText(a.id, b.id));
  const deterministic = {
    inputs: {
      source: input.source,
      thresholds: input.thresholds,
      lineCountSemantics: "@mokun/runtime workspace-quality-scan/countLines",
      historyWindowCommits: input.history?.requestedWindowCommits ?? 0
    },
    structure,
    boundaries: sourceEvidence.boundaries,
    typesAndLint: sourceEvidence.typesAndLint,
    testsAndCoverage,
    swift: sourceEvidence.swift,
    errors: sourceEvidence.errors,
    docs,
    dependencies,
    history,
    unknown,
    waivers: []
  };
  const metricsSha256 = createHash("sha256")
    .update(stableEvidenceJson(deterministic))
    .digest("hex");

  return {
    schemaVersion: QUALITY_EVIDENCE_SCHEMA_VERSION,
    mode: "observe",
    commit: input.repository.commit,
    generatedAt: input.generatedAt,
    metricsSha256,
    repository: {
      dirty: input.repository.dirty,
      trackedFileCount: input.repository.trackedFileCount
    },
    environment: input.environment,
    ...deterministic
  };
}

export function renderCodeQualityEvidenceMarkdown(evidence) {
  const areaRows = Object.entries(evidence.structure.areas)
    .map(
      ([area, stats]) =>
        `| ${area} | ${stats.product.files} | ${stats.test.files} | ${stats.product.lines} | ${stats.product.atOrAbove400} | ${stats.product.atOrAbove650} |`
    )
    .join("\n");
  const unknownRows = evidence.unknown.length
    ? evidence.unknown.map((item) => `- **${item.id}:** ${item.reason}`).join("\n")
    : "- None";
  return `# Code quality evidence\n\n- Schema: ${evidence.schemaVersion}\n- Mode: ${evidence.mode}\n- Commit: \`${evidence.commit}\`\n- Dirty worktree: ${evidence.repository.dirty}\n- Metrics SHA-256: \`${evidence.metricsSha256}\`\n- Generated: ${evidence.generatedAt}\n\n## Structure\n\n| Area | Product files | Test files | Product LOC | Product ≥400 | Product ≥650 |\n|---|---:|---:|---:|---:|---:|\n${areaRows}\n\n## Boundary findings\n\n- Runtime internal barrel imports: ${evidence.boundaries.runtimeInternalBarrelImports.length}\n- CLI deep runtime imports: ${evidence.boundaries.cliDeepRuntimeImports.length}\n\n## Type and failure candidates\n\n- Product explicit any: ${evidence.typesAndLint.explicitAny.product}\n- Test explicit any: ${evidence.typesAndLint.explicitAny.test}\n- Product unexplained empty catches: ${evidence.errors.unexplainedEmptyCatches.product}\n- Swift product try? candidates: ${evidence.swift.tryOptionalCandidates.product}\n\n## Tests and coverage\n\n- TypeScript test files: ${evidence.testsAndCoverage.typescript.files}\n- Swift test files: ${evidence.testsAndCoverage.swift.files}\n- Coverage status: ${evidence.testsAndCoverage.coverage.status}\n\n## Documentation and dependencies\n\n- Broken relative-link candidates: ${evidence.docs.brokenRelativeLinks.length}\n- Private tracker references: ${evidence.docs.privateTrackerReferences.length}\n- Open direct dependency ranges: ${evidence.dependencies.openDirectRanges.length}\n\n## Unknown / deferred evidence\n\n${unknownRows}\n`;
}

function buildStructure(files, thresholds, countLines, history) {
  const areas = {};
  const largeFiles = [];
  const churn = new Map(
    (history?.fileChanges ?? []).map((entry) => [normalizeEvidencePath(entry.path), entry.changes])
  );
  const inbound = buildEvidenceInboundCentrality(files);

  for (const file of files) {
    const classification = classifyEvidenceCodePath(file.path);
    if (!classification) continue;
    const lines = countLines(file.content);
    const area = (areas[classification.area] ??= emptyAreaStats());
    const role = area[classification.role];
    role.files += 1;
    role.lines += lines;
    if (lines >= thresholds.smellAtOrAbove) role.atOrAbove400 += 1;
    if (lines >= thresholds.errorAtOrAbove) role.atOrAbove650 += 1;
    if (lines >= thresholds.smellAtOrAbove) {
      const changes = churn.get(file.path) ?? 0;
      const inboundImports = inbound.get(file.path) ?? 0;
      largeFiles.push({
        path: file.path,
        area: classification.area,
        role: classification.role,
        lines,
        changes,
        inboundImports,
        priorityScore: Math.round(
          lines * (1 + Math.log1p(changes)) * (1 + Math.log1p(inboundImports))
        )
      });
    }
  }

  return {
    thresholds,
    areas: Object.fromEntries(Object.entries(areas).sort(([a], [b]) => compareEvidenceText(a, b))),
    largeFiles: largeFiles.sort(
      (a, b) => b.priorityScore - a.priorityScore || compareEvidenceText(a.path, b.path)
    )
  };
}

function emptyAreaStats() {
  return {
    product: { files: 0, lines: 0, atOrAbove400: 0, atOrAbove650: 0 },
    test: { files: 0, lines: 0, atOrAbove400: 0, atOrAbove650: 0 },
    fixture: { files: 0, lines: 0, atOrAbove400: 0, atOrAbove650: 0 },
    generated: { files: 0, lines: 0, atOrAbove400: 0, atOrAbove650: 0 }
  };
}

function buildHistoryEvidence(history) {
  return {
    windowCommits: history?.windowCommits ?? 0,
    requestedWindowCommits: history?.requestedWindowCommits ?? 0,
    completeWindow: history?.completeWindow === true,
    oldestCommit: history?.oldestCommit ?? null,
    topChangedFiles: [...(history?.topChangedFiles ?? [])]
      .map((entry) => ({ path: normalizeEvidencePath(entry.path), changes: entry.changes }))
      .sort((a, b) => b.changes - a.changes || compareEvidenceText(a.path, b.path))
      .slice(0, 50)
  };
}
