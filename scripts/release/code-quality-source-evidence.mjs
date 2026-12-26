import path from "node:path";
import ts from "typescript";
import {
  compareEvidenceSite,
  evidenceLineSite,
  normalizeEvidencePath
} from "./code-quality-evidence-utils.mjs";
import { CRITICAL_COVERAGE_TESTS, CRITICAL_FILES } from "./coverage-ratchet.mjs";

const CODE_EXT_RE = /\.(?:[cm]?[jt]sx?|swift)$/i;
const TS_EXT_RE = /\.(?:[cm]?ts|tsx)$/i;
const TEST_PATH_RE = /\.(?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)tests?\//i;
const FIXTURE_PATH_RE = /(?:^|\/)(?:fixtures|previewsupport)(?:\/|$)/i;
const GENERATED_PATH_RE =
  /(?:^|\/)(?:dist|build|\.build|__generated__)(?:\/|$)|\.generated\.|\.min\./i;
const IMPORT_KINDS = new Set([ts.SyntaxKind.ImportDeclaration, ts.SyntaxKind.ExportDeclaration]);

export function classifyEvidenceCodePath(filePath) {
  if (!CODE_EXT_RE.test(filePath) || /\.d\.ts$/i.test(filePath)) return null;
  let area;
  if (filePath.startsWith("packages/runtime/src/")) area = "runtime";
  else if (filePath.startsWith("packages/host/src/")) area = "cli";
  else if (filePath.startsWith("packages/core/src/")) area = "core";
  else if (
    filePath.startsWith("packages/swift-gui/Mokun/") ||
    filePath.startsWith("packages/swift-gui/MokunTests/")
  )
    area = "swift-gui";
  else if (filePath.startsWith("packages/ios-gui/")) area = "ios-gui";
  else if (filePath.startsWith("packages/MokunGUIKit/")) area = "MokunGUIKit";
  else if (filePath.startsWith("scripts/release/")) area = "release-scripts";
  else return null;

  let role = "product";
  if (GENERATED_PATH_RE.test(filePath)) role = "generated";
  else if (FIXTURE_PATH_RE.test(filePath)) role = "fixture";
  else if (
    TEST_PATH_RE.test(filePath) ||
    filePath.includes("/MokunTests/") ||
    filePath.includes("/Tests/")
  )
    role = "test";
  return { area, role };
}

export function buildEvidenceInboundCentrality(files) {
  const sourceFiles = files.filter((file) => TS_EXT_RE.test(file.path));
  const known = new Set(sourceFiles.map((file) => file.path));
  const inbound = new Map();
  for (const file of sourceFiles) {
    const source = parseTypeScript(file);
    walk(source, (node) => {
      if (
        !IMPORT_KINDS.has(node.kind) ||
        !node.moduleSpecifier ||
        !ts.isStringLiteral(node.moduleSpecifier)
      )
        return;
      const specifier = node.moduleSpecifier.text;
      if (!specifier.startsWith(".")) return;
      const base = normalizeEvidencePath(
        path.posix.join(path.posix.dirname(file.path), specifier.replace(/\.js$/i, ""))
      );
      const resolved = [
        base,
        `${base}.ts`,
        `${base}.tsx`,
        `${base}.mts`,
        `${base}.cts`,
        `${base}/index.ts`
      ].find((candidate) => known.has(candidate));
      if (resolved) inbound.set(resolved, (inbound.get(resolved) ?? 0) + 1);
    });
  }
  return inbound;
}

export function scanCodeQualitySources(files) {
  const anySites = { product: [], test: [] };
  const directives = { tsIgnore: [], tsExpectError: [], eslintDisable: [] };
  const emptyCatches = { product: [], test: [] };
  const swiftTryOptional = { product: [], test: [] };
  const runtimeInternalBarrelImports = [];
  const cliDeepRuntimeImports = [];
  const testStats = { cases: 0, suites: 0, skipped: 0, todo: 0, only: 0 };

  for (const file of files) {
    const classification = classifyEvidenceCodePath(file.path);
    if (!classification) continue;
    const testRole = classification.role === "test" ? "test" : "product";
    scanDirectives(file, directives);
    if (TS_EXT_RE.test(file.path)) {
      const source = parseTypeScript(file);
      walk(source, (node) => {
        if (node.kind === ts.SyntaxKind.AnyKeyword)
          anySites[testRole].push(sourceSite(source, node));
        if (ts.isCatchClause(node) && node.block.statements.length === 0) {
          const blockText = node.block.getText(source);
          emptyCatches[testRole].push({
            ...sourceSite(source, node),
            explained: /\/\*|\/\//.test(blockText)
          });
        }
        scanBoundaryImport(file.path, source, node, {
          runtimeInternalBarrelImports,
          cliDeepRuntimeImports
        });
      });
      if (testRole === "test") countTestDeclarations(file.content, testStats);
    } else if (/\.swift$/i.test(file.path)) {
      for (const match of file.content.matchAll(/\btry\?(?!\w)/g)) {
        swiftTryOptional[testRole].push(
          evidenceLineSite(file.path, file.content, match.index ?? 0)
        );
      }
    }
  }

  const unexplainedProduct = emptyCatches.product.filter((entry) => !entry.explained);
  const unexplainedTest = emptyCatches.test.filter((entry) => !entry.explained);
  return {
    boundaries: {
      runtimeInternalBarrelImports: runtimeInternalBarrelImports.sort(compareEvidenceSite),
      cliDeepRuntimeImports: cliDeepRuntimeImports.sort(compareEvidenceSite)
    },
    typesAndLint: {
      explicitAny: {
        product: anySites.product.length,
        test: anySites.test.length,
        sites: [...anySites.product, ...anySites.test].sort(compareEvidenceSite)
      },
      directives: Object.fromEntries(
        Object.entries(directives).map(([key, value]) => [key, value.sort(compareEvidenceSite)])
      )
    },
    errors: {
      emptyCatches: {
        product: emptyCatches.product.length,
        test: emptyCatches.test.length,
        sites: [...emptyCatches.product, ...emptyCatches.test].sort(compareEvidenceSite)
      },
      unexplainedEmptyCatches: {
        product: unexplainedProduct.length,
        test: unexplainedTest.length,
        sites: [...unexplainedProduct, ...unexplainedTest].sort(compareEvidenceSite)
      }
    },
    swift: {
      tryOptionalCandidates: {
        product: swiftTryOptional.product.length,
        test: swiftTryOptional.test.length,
        sites: [...swiftTryOptional.product, ...swiftTryOptional.test].sort(compareEvidenceSite)
      }
    },
    testStats
  };
}

export function buildStaticTestEvidence(files, stats) {
  const tsFiles = files.filter((file) => TEST_PATH_RE.test(file.path) && TS_EXT_RE.test(file.path));
  const swiftFiles = files.filter(
    (file) =>
      /\.swift$/i.test(file.path) &&
      (file.path.includes("/MokunTests/") || file.path.includes("/Tests/"))
  );
  return {
    typescript: { files: tsFiles.length, ...stats },
    swift: {
      files: swiftFiles.length,
      testMethodCandidates: swiftFiles.reduce(
        (sum, file) => sum + (file.content.match(/\bfunc\s+test\w*\s*\(/g)?.length ?? 0),
        0
      )
    },
    coverage: {
      status: "ratcheted",
      configuredProvider: "v8",
      commands: {
        criticalBaseline: "npm run test:coverage:critical",
        noRegression: "npm run test:coverage:ratchet",
        full: "npm run test:coverage"
      },
      baselinePath: "scripts/release/coverage-baseline.json",
      scope: {
        kind: "critical-subset",
        sourceFiles: [...CRITICAL_FILES],
        testFiles: [...CRITICAL_COVERAGE_TESTS],
        totalsAreNotProjectWide: true
      },
      reason:
        "Critical-policy coverage no-regression is enforced via coverage-ratchet.mjs; the reported total is the instrumented critical subset, not project-wide coverage. Full-package thresholds remain observe-only."
    }
  };
}

function scanBoundaryImport(filePath, source, node, findings) {
  if (
    !IMPORT_KINDS.has(node.kind) ||
    !node.moduleSpecifier ||
    !ts.isStringLiteral(node.moduleSpecifier)
  )
    return;
  const specifier = node.moduleSpecifier.text;
  if (filePath.startsWith("packages/runtime/src/") && specifier === "@mokun/runtime") {
    findings.runtimeInternalBarrelImports.push({ ...sourceSite(source, node), specifier });
  }
  if (filePath.startsWith("packages/host/src/") && /runtime\/src\//.test(specifier)) {
    findings.cliDeepRuntimeImports.push({ ...sourceSite(source, node), specifier });
  }
}

function scanDirectives(file, directives) {
  const patterns = [
    ["tsIgnore", /@ts-ignore\b/g],
    ["tsExpectError", /@ts-expect-error\b/g],
    ["eslintDisable", /eslint-disable(?:-next-line|-line)?\b/g]
  ];
  for (const [key, pattern] of patterns) {
    for (const match of file.content.matchAll(pattern)) {
      directives[key].push(evidenceLineSite(file.path, file.content, match.index ?? 0));
    }
  }
}

function countTestDeclarations(content, stats) {
  stats.cases += content.match(/\b(?:it|test)(?:\.each)?\s*\(/g)?.length ?? 0;
  stats.suites += content.match(/\bdescribe(?:\.each)?\s*\(/g)?.length ?? 0;
  stats.skipped += content.match(/\b(?:it|test|describe)\.(?:skip|skipIf)\b/g)?.length ?? 0;
  stats.todo += content.match(/\b(?:it|test)\.todo\b/g)?.length ?? 0;
  stats.only += content.match(/\b(?:it|test|describe)\.only\b/g)?.length ?? 0;
}

function parseTypeScript(file) {
  const kind = /tsx$/i.test(file.path) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(file.path, file.content, ts.ScriptTarget.Latest, true, kind);
}

function walk(node, visitor) {
  visitor(node);
  node.forEachChild((child) => walk(child, visitor));
}

function sourceSite(source, node) {
  const position = source.getLineAndCharacterOfPosition(node.getStart(source));
  return {
    file: normalizeEvidencePath(source.fileName),
    line: position.line + 1,
    column: position.character + 1
  };
}
