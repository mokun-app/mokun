/**
 * What the integration check judges per HTML page: its local references, the
 * bindings its scripts share, DOM id ownership and boot wiring.
 */

import { stat } from "node:fs/promises";
import { escapeRegExp } from "../../utils/literal-string.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { workspaceScanPath } from "../../workspace/workspace-scan-utils.js";
import {
  BOOT_EXPORT_RE,
  detectTopLevelBindings,
  extractHtmlElementIds,
  extractJsCreatedDomIds,
  findDualDomIdOwnership,
  findDuplicateBindingsAcrossScripts,
  type HtmlLocalRef
} from "./workspace-integration-source.js";

type IntegrationSeverity = "error" | "warning";

export interface IntegrationFinding {
  severity: IntegrationSeverity;
  file: string;
  message: string;
  detail?: string;
}

export interface HtmlEntry {
  htmlPath: string;
  scripts: string[];
  refs: HtmlLocalRef[];
}

export type ReadText = (rel: string) => Promise<string | null>;
export type GlobalExports = Map<string, { file: string; exports: Set<string> }>;

export async function isFile(workspaceRoot: string, relPath: string): Promise<boolean> {
  const abs = workspaceScanPath(workspaceRoot, relPath);
  if (!abs) return false;
  try {
    return (await stat(abs)).isFile();
  } catch (error) {
    noteSuppressedError("workspace-integration-check.isFile", error, "probe");
    return false;
  }
}

/** Local `src=` / `href=` references of one page: missing files and scripts that are not scripts. */
export async function pageRefFindings(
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
export async function scriptBindingFindings(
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
export async function domOwnershipFindings(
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
export async function bootWiringFindings(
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
