import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { validateSandbox } from "../../workspace/guards.js";
import {
  JS_TS_CODE_FILE_RE,
  TS_JS_FILE_RE,
  findAuthoredFiles,
  normalizeRelPath,
  readScannableText,
  resolveCandidateScanPaths,
  workspaceScanPath
} from "../../workspace/workspace-scan-utils.js";
import { freeCapitalizedNames } from "../missing-imports.js";
import { stripComments } from "../../utils/source-lexer.js";
import {
  notJudgedField,
  thirdPartyKindOfPath,
  thirdPartyKindOfText
} from "../../workspace/third-party-source.js";
import {
  resolveEcosystemConsistencyPaths,
  runEcosystemConsistencyChecks
} from "../ecosystem-consistency/index.js";
import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";

type ConsistencySeverity = "error" | "warning";

interface ConsistencyFinding {
  severity: ConsistencySeverity;
  file: string;
  message: string;
  detail?: string;
}

interface ModuleInfo {
  path: string;
  content: string;
  exports: Set<string>;
  declarations: Set<string>;
}

const COMMON_IDENTIFIERS = new Set([
  "as",
  "async",
  "await",
  "boolean",
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "default",
  "else",
  "export",
  "extends",
  "false",
  "finally",
  "for",
  "from",
  "function",
  "if",
  "import",
  "in",
  "interface",
  "let",
  "new",
  "null",
  "number",
  "object",
  "of",
  "return",
  "string",
  "switch",
  "this",
  "throw",
  "true",
  "try",
  "type",
  "undefined",
  "unknown",
  "var",
  "void",
  "while"
]);

function extractModuleInfo(relPath: string, content: string): ModuleInfo {
  const stripped = stripComments(content);
  const exports = new Set<string>();
  const declarations = new Set<string>();

  for (const match of stripped.matchAll(
    /\b(export\s+)?(?:async\s+)?(?:function|class|interface|type|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g
  )) {
    const name = match[2];
    if (!name) continue;
    declarations.add(name);
    if (match[1]) exports.add(name);
  }

  for (const match of stripped.matchAll(
    /\b(export\s+)?(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g
  )) {
    const name = match[2];
    if (!name) continue;
    declarations.add(name);
    if (match[1]) exports.add(name);
  }

  for (const match of stripped.matchAll(/\bexport\s*\{([^}]+)\}/g)) {
    const list = match[1] ?? "";
    for (const part of list.split(",")) {
      const cleaned = part.trim().replace(/^type\s+/i, "");
      if (!cleaned) continue;
      const aliasTarget = cleaned
        .split(/\s+as\s+/i)
        .pop()
        ?.trim();
      if (aliasTarget && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(aliasTarget)) {
        exports.add(aliasTarget);
      }
    }
  }

  if (/\bexport\s+default\b/.test(stripped)) exports.add("default");
  return { path: relPath, content, exports, declarations };
}

function resolveRelativeImport(
  importer: string,
  specifier: string,
  modulePaths: Set<string>
): string | null {
  if (!specifier.startsWith(".")) return null;
  const candidates = relativeImportCandidates(importer, specifier);
  return candidates.find((candidate) => modulePaths.has(candidate)) ?? null;
}

function relativeImportCandidates(importer: string, specifier: string): string[] {
  const rawBase = normalizeRelPath(
    path.posix.normalize(path.posix.join(path.posix.dirname(importer), specifier))
  );
  const ext = path.posix.extname(rawBase);
  const sourceBase = [".js", ".jsx", ".mjs", ".cjs"].includes(ext)
    ? rawBase.slice(0, -ext.length)
    : rawBase;
  return [
    rawBase,
    sourceBase,
    `${sourceBase}.ts`,
    `${sourceBase}.tsx`,
    `${sourceBase}.js`,
    `${sourceBase}.jsx`,
    `${sourceBase}.mts`,
    `${sourceBase}.cts`,
    `${sourceBase}/index.ts`,
    `${sourceBase}/index.tsx`,
    `${sourceBase}/index.js`,
    `${sourceBase}/index.jsx`
  ];
}

async function resolveRelativeImportOnDisk(
  workspaceRoot: string,
  importer: string,
  specifier: string
): Promise<string | null> {
  if (!specifier.startsWith(".")) return null;
  const candidates = relativeImportCandidates(importer, specifier);
  for (const candidate of candidates) {
    try {
      const abs = validateSandbox(workspaceRoot, candidate);
      const s = await stat(abs);
      if (s.isFile()) return candidate;
    } catch (error) {
      noteSuppressedError(
        "workspace-consistency-check.resolveRelativeImportOnDisk",
        error,
        "probe"
      );

      continue;
    }
  }
  return null;
}

function parseNamedImports(content: string): Array<{ names: string[]; specifier: string }> {
  const imports: Array<{ names: string[]; specifier: string }> = [];
  const stripped = stripComments(content);
  for (const match of stripped.matchAll(
    /(?:^|[\r\n])\s*import\s+(?:type\s+)?\{([^}]+)\}\s+from\s+["']([^"']+)["']/g
  )) {
    const rawNames = match[1] ?? "";
    const specifier = match[2] ?? "";
    const names = rawNames
      .split(",")
      .map(
        (part) =>
          part
            .trim()
            .split(/\s+as\s+/i)[0]
            ?.trim() ?? ""
      )
      .filter((name) => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name));
    imports.push({ names, specifier });
  }
  return imports;
}

function collectIdentifierSpellings(modules: ModuleInfo[]): Map<string, Set<string>> {
  const groups = new Map<string, Set<string>>();
  for (const mod of modules) {
    for (const identifier of mod.exports) {
      if (identifier === "default") continue;
      if (identifier.length < 4 || COMMON_IDENTIFIERS.has(identifier)) continue;
      if (/^[A-Z0-9_]+$/.test(identifier)) continue;
      const normalized = identifier.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (normalized.length < 4) continue;
      let set = groups.get(normalized);
      if (!set) {
        set = new Set();
        groups.set(normalized, set);
      }
      set.add(identifier);
    }
  }
  return groups;
}

function nameSimilarity(a: string, b: string): number {
  const left = a.toLowerCase().replace(/[^a-z0-9]/g, "");
  const right = b.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (left === right) return 1;
  if (left.length < 3 || right.length < 3) return 0;
  let overlap = 0;
  for (const ch of new Set(left)) {
    if (right.includes(ch)) overlap++;
  }
  return overlap / Math.max(new Set(left + right).size, 1);
}

function closestExport(name: string, exports: Set<string>): string | null {
  let best: { name: string; score: number } | null = null;
  for (const candidate of exports) {
    if (candidate === "default") continue;
    const score = nameSimilarity(name, candidate);
    if (!best || score > best.score) best = { name: candidate, score };
  }
  return best && best.score >= 0.72 ? best.name : null;
}

/** Every readable JS/TS file as a module record; an unreadable file is a finding. */
async function readModules(
  workspaceRoot: string,
  uniquePaths: string[]
): Promise<{ modules: ModuleInfo[]; findings: ConsistencyFinding[] }> {
  const findings: ConsistencyFinding[] = [];
  const modules: ModuleInfo[] = [];

  for (const rel of uniquePaths) {
    let content: string;
    try {
      const abs = validateSandbox(workspaceRoot, rel);
      const s = await stat(abs);
      if (!s.isFile()) continue;
      content = await readFile(abs, "utf8");
    } catch (error) {
      findings.push({
        severity: "error",
        file: rel,
        message: "File could not be read.",
        detail: unknownErrorMessage(error)
      });
      continue;
    }
    if (TS_JS_FILE_RE.test(rel)) modules.push(extractModuleInfo(rel, content));
  }
  return { modules, findings };
}

/** The first other module that exports each name: the scanned ones, then the rest of the project. */
async function exportIndex(
  workspaceRoot: string,
  modules: readonly ModuleInfo[],
  maxFiles: number
): Promise<Map<string, string>> {
  const known = new Map(modules.map((mod) => [mod.path, mod.exports]));
  const { paths } = await findAuthoredFiles({
    workspaceRoot,
    limit: maxFiles,
    filePattern: TS_JS_FILE_RE
  });
  for (const rel of paths) {
    const abs = known.has(rel) ? null : workspaceScanPath(workspaceRoot, rel);
    const text = abs ? await readScannableText(abs) : null;
    if (text !== null) known.set(rel, extractModuleInfo(rel, text).exports);
  }
  const index = new Map<string, string>();
  for (const [rel, names] of known) {
    for (const name of names) if (!index.has(name)) index.set(name, rel);
  }
  return index;
}

/** Names a module uses, does not import, and another module of the project exports. */
async function missingImportFindings(
  workspaceRoot: string,
  modules: readonly ModuleInfo[],
  maxFiles: number
): Promise<ConsistencyFinding[]> {
  const findings: ConsistencyFinding[] = [];
  let index: Map<string, string> | undefined;
  for (const mod of modules) {
    for (const { name, line } of await freeCapitalizedNames(mod.content, mod.path)) {
      index ??= await exportIndex(workspaceRoot, modules, maxFiles);
      const source = index.get(name);
      if (!source || source === mod.path) continue;
      findings.push({
        severity: "error",
        file: mod.path,
        message: `\`${name}\` is used but not imported; ${source} exports it.`,
        detail: `line ${line}`
      });
    }
  }
  return findings;
}

/** Named imports of relative modules that resolve nowhere or name an export the target lacks. */
async function namedImportFindings(
  workspaceRoot: string,
  modules: ModuleInfo[]
): Promise<ConsistencyFinding[]> {
  const findings: ConsistencyFinding[] = [];
  const modulePaths = new Set(modules.map((mod) => mod.path));
  const modulesByPath = new Map(modules.map((mod) => [mod.path, mod]));

  for (const mod of [...modules]) {
    for (const namedImport of parseNamedImports(mod.content)) {
      let resolved = resolveRelativeImport(mod.path, namedImport.specifier, modulePaths);
      if (!resolved) {
        resolved = await resolveRelativeImportOnDisk(
          workspaceRoot,
          mod.path,
          namedImport.specifier
        );
        if (resolved && !modulesByPath.has(resolved)) {
          try {
            const abs = validateSandbox(workspaceRoot, resolved);
            const text = await readFile(abs, "utf8");
            const targetInfo = extractModuleInfo(resolved, text);
            // A library answers for the names it exports; its own code is not judged.
            if (!thirdPartyKindOfPath(resolved) && !thirdPartyKindOfText(resolved, text)) {
              modules.push(targetInfo);
            }
            modulePaths.add(resolved);
            modulesByPath.set(resolved, targetInfo);
          } catch (error) {
            // handled below
            noteSuppressedError(
              "workspace-consistency-check.workspaceConsistencyCheck",
              error,
              "probe"
            );
          }
        }
      }
      if (!resolved) {
        if (namedImport.specifier.startsWith(".")) {
          findings.push({
            severity: "error",
            file: mod.path,
            message: `Relative import target not found: ${namedImport.specifier}`
          });
        }
        continue;
      }
      const target = modulesByPath.get(resolved);
      if (!target) continue;
      for (const name of namedImport.names) {
        if (!target.exports.has(name)) {
          const closest = closestExport(name, target.exports);
          findings.push({
            severity: "error",
            file: mod.path,
            message: `Named import \`${name}\` is not exported by ${resolved}.`,
            detail:
              (closest
                ? `Fix hint: import \`${closest}\` from ${resolved}, or export \`${name}\` there if it is the intended canonical name. `
                : "") +
              (target.exports.size > 0
                ? `Available exports: ${[...target.exports].sort().join(", ")}`
                : "Target has no detected named exports.")
          });
        }
      }
    }
  }
  return findings;
}

export async function workspaceConsistencyCheck(
  workspaceRoot: string,
  args: Record<string, unknown>
): Promise<string> {
  const maxFiles =
    typeof args.max_files === "number"
      ? Math.max(1, Math.min(200, Math.floor(args.max_files)))
      : 80;
  const requested = Array.isArray(args.paths)
    ? args.paths.filter(
        (item): item is string => typeof item === "string" && item.trim().length > 0
      )
    : undefined;

  const { paths: uniquePaths, thirdParty } = await resolveCandidateScanPaths({
    workspaceRoot,
    ...(requested ? { requestedPaths: requested } : {}),
    filePattern: JS_TS_CODE_FILE_RE,
    maxFiles,
    fallbackLimit: Math.min(maxFiles, 80)
  });

  const ecosystem = await resolveEcosystemConsistencyPaths(
    workspaceRoot,
    requested ?? uniquePaths,
    maxFiles
  );
  const ecosystemPaths = ecosystem.paths;
  const allCheckedPaths = [...new Set([...uniquePaths, ...ecosystemPaths])];

  const { modules, findings: readFindings } = await readModules(workspaceRoot, uniquePaths);
  const findings: ConsistencyFinding[] = readFindings;

  findings.push(...(await missingImportFindings(workspaceRoot, modules, maxFiles)));
  findings.push(...(await namedImportFindings(workspaceRoot, modules)));

  const spellingGroups = collectIdentifierSpellings(modules);
  for (const spellings of spellingGroups.values()) {
    const variants = [...spellings].sort();
    if (variants.length < 2 || variants.length > 5) continue;
    findings.push({
      severity: "warning",
      file: "(multiple files)",
      message: `Identifier spelling drift: ${variants.map((name) => `\`${name}\``).join(", ")} share the same normalized spelling.`
    });
  }

  if (ecosystemPaths.length > 0) {
    const ecosystemFindings = await runEcosystemConsistencyChecks({
      workspaceRoot,
      relPaths: ecosystemPaths
    });
    for (const finding of ecosystemFindings) {
      findings.push({
        severity: finding.severity,
        file: finding.file,
        message: finding.message,
        ...(finding.detail ? { detail: finding.detail } : {})
      });
    }
  }

  const errorCount = findings.filter((finding) => finding.severity === "error").length;
  const warningCount = findings.filter((finding) => finding.severity === "warning").length;
  return JSON.stringify(
    {
      success: errorCount === 0,
      checked_files: allCheckedPaths,
      ...notJudgedField([...thirdParty, ...ecosystem.thirdParty]),
      summary:
        errorCount === 0 && warningCount === 0
          ? "Consistency check passed."
          : `${errorCount} error(s), ${warningCount} warning(s).`,
      findings
    },
    null,
    2
  );
}
