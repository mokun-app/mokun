import path from "node:path";
import {
  readScannableText,
  resolveCandidateScanPaths,
  workspaceScanPath
} from "../../workspace/workspace-scan-utils.js";
import { findMissingRelativeImports } from "../reference-coherence.js";
import {
  collectMemberCalls,
  detectGlobalModules,
  inlineModuleScriptBodies,
  parseHtmlLocalRefs,
  parseReturnExports
} from "./workspace-integration-source.js";
import {
  bootWiringFindings,
  domOwnershipFindings,
  isFile,
  pageRefFindings,
  scriptBindingFindings,
  type GlobalExports,
  type HtmlEntry,
  type IntegrationFinding,
  type ReadText
} from "./workspace-integration-pages.js";
import { notJudgedField } from "../../workspace/third-party-source.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/** Reads each file once per check; null for one that cannot be read, is too large or lies outside the workspace. */
function createCachedReader(workspaceRoot: string): (rel: string) => Promise<string | null> {
  const cache = new Map<string, Promise<string | null>>();
  return (rel) => {
    let pending = cache.get(rel);
    if (!pending) {
      const abs = workspaceScanPath(workspaceRoot, rel);
      pending = abs ? readScannableText(abs) : Promise.resolve(null);
      cache.set(rel, pending);
    }
    return pending;
  };
}

async function addCommonHtmlEntries(
  workspaceRoot: string,
  scanPaths: string[],
  maxFiles: number
): Promise<string[]> {
  const paths = new Set(scanPaths);
  const candidates = ["index.html", "public/index.html", "src/index.html", "app/index.html"];
  for (const rel of candidates) {
    if (paths.size >= maxFiles) break;
    if (paths.has(rel)) continue;
    if (await isFile(workspaceRoot, rel)) paths.add(rel);
  }
  return [...paths];
}

async function findHtmlEntries(
  workspaceRoot: string,
  scanPaths: string[],
  readText: (rel: string) => Promise<string | null>
): Promise<HtmlEntry[]> {
  const htmlFiles = scanPaths.filter((p) => /\.html?$/i.test(p));
  const entries: HtmlEntry[] = [];
  for (const rel of htmlFiles) {
    const html = await readText(rel);
    if (html === null) continue;
    const refs = parseHtmlLocalRefs(
      html,
      path.dirname(path.join(workspaceRoot, rel)),
      workspaceRoot
    );
    const scripts = refs.filter((ref) => ref.kind === "script").map((ref) => ref.relPath);
    entries.push({ htmlPath: rel, scripts, refs });
  }
  return entries;
}

/** Global-scope modules (`const X = (() => { … return {…} })()`) and what each returns. */
async function collectGlobalExports(jsPaths: string[], readText: ReadText): Promise<GlobalExports> {
  const globalExports: GlobalExports = new Map();

  for (const rel of jsPaths) {
    const content = await readText(rel);
    if (content === null) continue;
    for (const globalName of detectGlobalModules(content)) {
      const exports = parseReturnExports(content);
      if (exports.size === 0) continue;
      globalExports.set(globalName, { file: rel, exports });
    }
  }
  return globalExports;
}

/** `Module.method()` calls the module's return object does not export. */
async function missingMemberFindings(
  jsPaths: string[],
  globalExports: GlobalExports,
  readText: ReadText
): Promise<IntegrationFinding[]> {
  const findings: IntegrationFinding[] = [];
  const allCalls = new Map<string, Set<string>>();
  for (const rel of jsPaths) {
    const content = await readText(rel);
    if (content === null) continue;
    for (const [globalName, methods] of collectMemberCalls(content)) {
      if (!allCalls.has(globalName)) allCalls.set(globalName, new Set());
      for (const method of methods) allCalls.get(globalName)!.add(method);
    }
  }

  for (const [globalName, methods] of allCalls) {
    const moduleInfo = globalExports.get(globalName);
    if (!moduleInfo) continue;
    for (const method of methods) {
      if (moduleInfo.exports.has(method)) continue;
      findings.push({
        severity: "error",
        file: moduleInfo.file,
        message: `\`${globalName}.${method}()\` is called but not exported from the module return object`,
        detail: `Defined in ${moduleInfo.file}; exports: ${[...moduleInfo.exports].join(", ") || "(none parsed)"}`
      });
    }
  }
  return findings;
}

/** Relative imports (files and inline module scripts) whose target is missing. */
async function importFindings(
  workspaceRoot: string,
  jsPaths: string[],
  htmlEntries: HtmlEntry[],
  readText: ReadText
): Promise<IntegrationFinding[]> {
  const findings: IntegrationFinding[] = [];
  const jsToScanForImports = new Set(jsPaths);
  for (const entry of htmlEntries) {
    for (const script of entry.scripts) jsToScanForImports.add(script);
  }
  for (const rel of jsToScanForImports) {
    const content = await readText(rel);
    if (content === null) continue;
    for (const missing of await findMissingRelativeImports(workspaceRoot, rel, content)) {
      findings.push({
        severity: "error",
        file: missing.importer,
        message: missing.message
      });
    }
  }

  // Inline module scripts import like files do; a missing target there is the
  // same fact as a missing `src=` (a page shipped with
  // `<script type="module">import "./missing.js"</script>` passed every
  // Done-blocking check once the heuristic browser gate stopped holding Done).
  for (const entry of htmlEntries) {
    const html = await readText(entry.htmlPath);
    if (html === null) continue;
    for (const body of inlineModuleScriptBodies(html)) {
      for (const missing of await findMissingRelativeImports(workspaceRoot, entry.htmlPath, body)) {
        findings.push({ severity: "error", file: entry.htmlPath, message: missing.message });
      }
    }
  }
  return findings;
}

export async function workspaceIntegrationCheck(
  workspaceRoot: string,
  args: Record<string, unknown> = {}
): Promise<string> {
  const maxFiles = Math.max(1, Math.min(120, Math.floor(Number(args.max_files) || 80)));
  const requested = Array.isArray(args.paths)
    ? (args.paths as unknown[]).filter(
        (item): item is string => typeof item === "string" && item.trim().length > 0
      )
    : undefined;

  const { paths: initialScanPaths, thirdParty } = await resolveCandidateScanPaths({
    workspaceRoot,
    ...(requested && requested.length > 0 ? { requestedPaths: requested } : {}),
    filePattern: /\.(?:[cm]?[jt]sx?|mjs|cjs|html?)$/i,
    maxFiles
  });
  const scanPaths = await addCommonHtmlEntries(workspaceRoot, initialScanPaths, maxFiles);
  const jsPaths = scanPaths.filter((p) => /\.m?js$/i.test(p));

  const readText = createCachedReader(workspaceRoot);
  const findings: IntegrationFinding[] = [];
  const globalExports = await collectGlobalExports(jsPaths, readText);
  findings.push(...(await missingMemberFindings(jsPaths, globalExports, readText)));
  const htmlEntries = await findHtmlEntries(workspaceRoot, scanPaths, readText);
  findings.push(...(await importFindings(workspaceRoot, jsPaths, htmlEntries, readText)));
  for (const entry of htmlEntries) {
    findings.push(...(await pageRefFindings(workspaceRoot, entry)));
    findings.push(...(await scriptBindingFindings(entry, readText)));
    findings.push(...(await domOwnershipFindings(entry, readText)));
    findings.push(...(await bootWiringFindings(entry, globalExports, readText)));
  }

  const errors = findings.filter((f) => f.severity === "error");
  const warnings = findings.filter((f) => f.severity === "warning");
  const success = errors.length === 0;

  return JSON.stringify({
    success,
    summary: success
      ? warnings.length > 0
        ? `Integration check passed with ${warnings.length} warning(s).`
        : `Integration check passed (${globalExports.size} global module(s) scanned).`
      : `Integration check failed: ${errors.length} error(s), ${warnings.length} warning(s).`,
    global_module_count: globalExports.size,
    html_entry_count: htmlEntries.length,
    error_count: errors.length,
    warning_count: warnings.length,
    ...notJudgedField(thirdParty),
    findings: findings.slice(0, 40)
  });
}

export function parseIntegrationCheckSuccess(raw: string): boolean {
  try {
    return (JSON.parse(raw) as { success?: boolean }).success === true;
  } catch (error) {
    noteSuppressedError("workspace-integration-check.parseIntegrationCheckSuccess", error, "probe");
    return false;
  }
}
