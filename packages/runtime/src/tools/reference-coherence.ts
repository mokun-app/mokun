/**
 * Reference coherence plane: local HTML/script/link targets and relative JS/TS
 * imports must resolve to files that exist. One mechanism for "no silent
 * dangling refs" — used by workspace_integration_check (and reusable elsewhere).
 */

import { existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { normalizeRelPath } from "../workspace/workspace-scan-utils.js";
import { validateSandbox } from "../workspace/guards.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { hasTemplateSyntax } from "./page-references.js";
import { stripComments } from "../utils/source-lexer.js";

export interface MissingRelativeImport {
  importer: string;
  specifier: string;
  message: string;
}

function isExternalOrSpecialHtmlRef(raw: string): boolean {
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(raw);
}

function stripUrlSuffix(raw: string): string {
  return raw.split(/[?#]/, 1)[0]?.trim() ?? "";
}

/**
 * Map an HTML `src` / `href` to a workspace-relative file.
 *
 * Site-root paths (`/js/app.js`) are static-server roots, not OS absolutes —
 * `path.resolve(htmlDir, "/js/app.js")` crawled to `/js/app.js` and then
 * `../../../../js/app.js` relative to the workspace (OmniTool node-syntax lie).
 * The root is the workspace, or the page's own folder (`public/`) where only
 * that one holds the file.
 */
export function resolveHtmlLocalRef(
  raw: string,
  htmlDirAbs: string,
  workspaceRoot: string
): string | null {
  if (hasTemplateSyntax(raw)) return null;
  const withoutSuffix = stripUrlSuffix(raw);
  if (!withoutSuffix || isExternalOrSpecialHtmlRef(withoutSuffix)) return null;
  const fromRoot = withoutSuffix.startsWith("/");
  const local = withoutSuffix.replace(/^\/+/, "");
  const inWorkspace = path.resolve(workspaceRoot, local);
  const besidePage = path.resolve(htmlDirAbs, local);
  const abs =
    fromRoot && (existsSync(inWorkspace) || !existsSync(besidePage)) ? inWorkspace : besidePage;
  const root = path.resolve(workspaceRoot);
  const resolved = path.resolve(abs);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) return null;
  const rel = normalizeRelPath(path.relative(root, resolved));
  if (!rel || rel === "." || rel.startsWith("../")) return null;
  return rel;
}

/** Relative import/export/dynamic-import/require specifiers (`.` / `..` only). */
export function extractRelativeImportSpecifiers(content: string): string[] {
  const stripped = stripComments(content);
  const specs = new Set<string>();
  const patterns: RegExp[] = [
    /\b(?:import|export)\s+(?:type\s+)?(?:[^'"\n;]+?\s+from\s+)["'](\.[^"']+)["']/g,
    /\bimport\s*\(\s*["'](\.[^"']+)["']\s*\)/g,
    /\bimport\s+["'](\.[^"']+)["']/g,
    /\brequire\s*\(\s*["'](\.[^"']+)["']\s*\)/g
  ];
  for (const re of patterns) {
    for (const match of stripped.matchAll(re)) {
      const spec = match[1]?.trim();
      if (!spec?.startsWith(".")) continue;
      // Unresolved template pieces are assertion STRINGS, not module paths —
      // `import "../lib/${lib}.js"` inside a test literal must not register as
      // a real dynamic import.
      if (spec.includes("${")) continue;
      specs.add(spec);
    }
  }
  return [...specs];
}

export function relativeImportCandidates(importer: string, specifier: string): string[] {
  const rawBase = normalizeRelPath(
    path.posix.normalize(path.posix.join(path.posix.dirname(importer), specifier))
  );
  const ext = path.posix.extname(rawBase);
  const sourceBase = [".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts"].includes(ext)
    ? rawBase.slice(0, -ext.length)
    : rawBase;
  return [
    rawBase,
    sourceBase,
    `${sourceBase}.ts`,
    `${sourceBase}.tsx`,
    `${sourceBase}.js`,
    `${sourceBase}.jsx`,
    `${sourceBase}.mjs`,
    `${sourceBase}.cjs`,
    `${sourceBase}.mts`,
    `${sourceBase}.cts`,
    `${sourceBase}/index.ts`,
    `${sourceBase}/index.tsx`,
    `${sourceBase}/index.js`,
    `${sourceBase}/index.jsx`
  ];
}

export async function resolveRelativeImportOnDisk(
  workspaceRoot: string,
  importer: string,
  specifier: string
): Promise<string | null> {
  if (!specifier.startsWith(".")) return null;
  for (const candidate of relativeImportCandidates(importer, specifier)) {
    try {
      const abs = validateSandbox(workspaceRoot, candidate);
      const s = await stat(abs);
      if (s.isFile()) return candidate;
    } catch (error) {
      noteSuppressedError("reference-coherence.resolveRelativeImportOnDisk", error, "probe");
      continue;
    }
  }
  return null;
}

/** Missing relative import targets for one importer file. */
export async function findMissingRelativeImports(
  workspaceRoot: string,
  importer: string,
  content: string
): Promise<MissingRelativeImport[]> {
  const missing: MissingRelativeImport[] = [];
  for (const specifier of extractRelativeImportSpecifiers(content)) {
    const resolved = await resolveRelativeImportOnDisk(workspaceRoot, importer, specifier);
    if (resolved) continue;
    missing.push({
      importer,
      specifier,
      message: `Relative import \`${specifier}\` points to a missing local module`
    });
  }
  return missing;
}
