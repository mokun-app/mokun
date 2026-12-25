import { stat } from "node:fs/promises";
import path from "node:path";
import { escapeRegExp } from "../../utils/literal-string.js";
import {
  readScannableText,
  resolveCandidateScanPaths,
  workspaceScanPath
} from "../../workspace/workspace-scan-utils.js";
import { findMissingRelativeImports } from "../reference-coherence.js";
import {
  BOOT_EXPORT_RE,
  collectMemberCalls,
  detectGlobalModules,
  detectTopLevelBindings,
  extractHtmlElementIds,
  extractJsCreatedDomIds,
  findDualDomIdOwnership,
  findDuplicateBindingsAcrossScripts,
  inlineModuleScriptBodies,
  parseHtmlLocalRefs,
  parseReturnExports,
  type HtmlLocalRef
} from "./workspace-integration-source.js";
import { notJudgedField } from "../../workspace/third-party-source.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

type IntegrationSeverity = "error" | "warning";

export interface IntegrationFinding {
  severity: IntegrationSeverity;
  file: string;
  message: string;
  detail?: string;
}

interface HtmlEntry {
  htmlPath: string;
  scripts: string[];
  refs: HtmlLocalRef[];
}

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

async function isFile(workspaceRoot: string, relPath: string): Promise<boolean> {
  const abs = workspaceScanPath(workspaceRoot, relPath);
  if (!abs) return false;
  try {
    return (await stat(abs)).isFile();
  } catch (error) {
    noteSuppressedError("workspace-integration-check.isFile", error, "probe");
    return false;
  }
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

type ReadText = (rel: string) => Promise<string | null>;
type GlobalExports = Map<string, { file: string; exports: Set<string> }>;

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

/** Local `src=` / `href=` references of one page: missing files and scripts that are not scripts. */
async function pageRefFindings(
  workspaceRoot: string,
  entry: HtmlEntry
): Promise<IntegrationFinding[]> {
  const findings: IntegrationFinding[] = [];
  for (const ref of entry.refs) {
    if (!(await isFile(workspaceRoot, ref.relPath))) {
      findings.push({
        severity: "error",
        file: entry.htmlPath,
        message: `HTML ${ref.kind} reference \`${ref.raw}\` points to missing local file \`${ref.relPath}\``,
        detail:
          "Do not reference future files from HTML. Create and verify the file in the current runnable slice, or remove the reference until that slice exists."
      });
      continue;
    }

    if (ref.kind === "script") {
      if (/\.json$/i.test(ref.relPath)) {
        findings.push({
          severity: "error",
          file: entry.htmlPath,
          message: `JSON data file \`${ref.relPath}\` is loaded with a <script src> tag`,
          detail:
            "Browsers do not execute JSON as JavaScript. Use fetch(), inline application/json data, or convert the data to a JS module."
        });
      } else if (!/\.(?:[cm]?js|mjs|jsx|tsx?)$/i.test(ref.relPath)) {
        findings.push({
          severity: "error",
          file: entry.htmlPath,
          message: `Script reference \`${ref.relPath}\` does not point to a JavaScript/TypeScript file`
        });
      }
    }
  }
  return findings;
}

/** One top-level binding defined in two script tags of the same page. */
async function scriptBindingFindings(
  entry: HtmlEntry,
  readText: ReadText
): Promise<IntegrationFinding[]> {
  const findings: IntegrationFinding[] = [];
  // Shared global scope: each top-level binding may be defined in only one
  // script tag. Redeclaring in the entry after a module owns it is the
  // inline+modular class (e.g. const Input in input.js and again in main.js).
  if (entry.scripts.length >= 2) {
    const scriptBindings: Array<{ file: string; bindings: string[] }> = [];
    for (const scriptPath of entry.scripts) {
      // unreadable scripts are reported elsewhere
      const content = await readText(scriptPath);
      if (content === null) continue;
      scriptBindings.push({ file: scriptPath, bindings: detectTopLevelBindings(content) });
    }
    for (const dup of findDuplicateBindingsAcrossScripts(scriptBindings)) {
      const owners = dup.files.join(", ");
      const entryScript = entry.scripts[entry.scripts.length - 1];
      const entryOwns = entryScript ? dup.files.includes(entryScript) : false;
      findings.push({
        severity: "error",
        file: entry.htmlPath,
        message: `Duplicate top-level binding \`${dup.name}\` across HTML-linked scripts: ${owners}`,
        detail: entryOwns
          ? `Multi-script pages share one global scope. Keep a single definition of \`${dup.name}\` in its module; the entry script (\`${entryScript}\`) should call/use it — not redeclare it. Remove the duplicate from the entry (or from the earlier module if the entry is the intended owner).`
          : `Multi-script pages share one global scope. Define \`${dup.name}\` in exactly one of: ${owners}.`
      });
    }
  }
  return findings;
}

/** An id declared in the page's HTML and created again by its scripts. */
async function domOwnershipFindings(
  entry: HtmlEntry,
  readText: ReadText
): Promise<IntegrationFinding[]> {
  const findings: IntegrationFinding[] = [];
  // Dual DOM ownership: static HTML declares an id and JS also creates the same id.
  // An unreadable page is reported elsewhere.
  const htmlRaw = await readText(entry.htmlPath);
  if (htmlRaw !== null) {
    const htmlIds = extractHtmlElementIds(htmlRaw);
    const jsCreated: string[] = [];
    for (const scriptPath of entry.scripts) {
      const jsRaw = await readText(scriptPath);
      if (jsRaw !== null) jsCreated.push(...extractJsCreatedDomIds(jsRaw));
    }
    for (const id of findDualDomIdOwnership(htmlIds, jsCreated)) {
      findings.push({
        severity: "error",
        file: entry.htmlPath,
        message: `Dual DOM ownership for id \`${id}\`: declared in HTML and recreated in JS`,
        detail:
          `Pick one owner — either keep \`${id}\` in HTML and only wire listeners in JS (getElementById), ` +
          `or remove it from HTML and create it once in JS. Duplicating both produces repeated controls.`
      });
    }
  }
  return findings;
}

/** Boot exports (`init`, `start`, …) the page's entry script never calls. */
async function bootWiringFindings(
  entry: HtmlEntry,
  globalExports: GlobalExports,
  readText: ReadText
): Promise<IntegrationFinding[]> {
  const findings: IntegrationFinding[] = [];
  const entryScript = entry.scripts[entry.scripts.length - 1];
  if (!entryScript) return findings;
  const entryContent = await readText(entryScript);
  if (entryContent === null) {
    findings.push({
      severity: "warning",
      file: entry.htmlPath,
      message: `Entry script \`${entryScript}\` from ${entry.htmlPath} is unreadable`
    });
    return findings;
  }

  for (const [globalName, moduleInfo] of globalExports) {
    const bootExports = [...moduleInfo.exports].filter((name) => BOOT_EXPORT_RE.test(name));
    for (const bootName of bootExports) {
      const callPattern = new RegExp(
        `\\b${escapeRegExp(globalName)}\\.${escapeRegExp(bootName)}\\s*\\(`
      );
      if (!callPattern.test(entryContent)) {
        findings.push({
          severity: "error",
          file: entryScript,
          message: `\`${globalName}.${bootName}()\` is exported from ${moduleInfo.file} but never called from the HTML entry script`,
          detail: `Wire ${globalName}.${bootName}() in ${entryScript} (loaded by ${entry.htmlPath}) before declaring the app done.`
        });
      }
    }
  }

  if (entry.scripts.length >= 2) {
    const unwired = [...globalExports.entries()].filter(([name, info]) => {
      const hasBoot = [...info.exports].some((e) => BOOT_EXPORT_RE.test(e));
      return hasBoot && !new RegExp(`\\b${escapeRegExp(name)}\\.`).test(entryContent);
    });
    if (unwired.length > 0 && !/\binit\s*\(/.test(entryContent)) {
      findings.push({
        severity: "warning",
        file: entry.htmlPath,
        message: `Multi-script HTML app (${entry.scripts.length} scripts) — confirm boot wiring in \`${entryScript}\``,
        detail: `Modules with boot exports: ${unwired.map(([n]) => n).join(", ")}`
      });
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
