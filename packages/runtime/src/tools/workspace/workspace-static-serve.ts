import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import {
  DEFAULT_SCAN_IGNORED_DIRS,
  findWorkspaceFiles,
  normalizeRelPath
} from "../../workspace/workspace-scan-utils.js";
import { resolveWorkspaceToolPath } from "../../workspace/workspace-path-resolve.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { detectWorkspaceManifest } from "../runnable-preflight.js";
import { readPackageJsonShape } from "../project-tooling-probe.js";
import { parseHtmlLocalRefs } from "./workspace-integration-source.js";

/** Well-known static entry locations — never product/project names as logic. */
const FIXED_HTML_ENTRY_CANDIDATES = [
  "index.html",
  "public/index.html",
  "dist/index.html",
  "build/index.html"
] as const;

/** Top-level dirs we never treat as a static HTML project root. */
const SKIP_HTML_ENTRY_DIRS = new Set([
  ...DEFAULT_SCAN_IGNORED_DIRS,
  ".next",
  "vendor",
  "target",
  "out",
  "__pycache__"
]);

/** An entry `detectHtmlEntry` finds without being told: a fixed candidate or a one-level `index.html`. */
export function isDiscoverableHtmlEntry(rel: string): boolean {
  const normalized = normalizeRelPath(rel);
  if ((FIXED_HTML_ENTRY_CANDIDATES as readonly string[]).includes(normalized)) return true;
  const parts = normalized.split("/");
  return parts.length === 2 && parts[1] === "index.html" && !SKIP_HTML_ENTRY_DIRS.has(parts[0]!);
}

/** Scripts that start a server or a watcher the page is opened through. */
const SERVER_SCRIPTS = ["dev", "start", "serve"] as const;

/**
 * A page that asks its site root for a file nobody has on disk, in a project
 * that starts its own server: the server answers that address (`/main.js` built
 * from `main.ts`, a mounted folder), so only it can show the page.
 */
function asksItsServer(workspaceRoot: string, rel: string): boolean {
  const manifest = detectWorkspaceManifest(workspaceRoot);
  if (manifest === null) return false;
  if (manifest === "node") {
    const scripts = readPackageJsonShape(workspaceRoot)?.scripts ?? {};
    if (!SERVER_SCRIPTS.some((name) => name in scripts)) return false;
  }
  const page = path.join(workspaceRoot, rel);
  if (!existsSync(page)) return false;
  return parseHtmlLocalRefs(readFileSync(page, "utf8"), path.dirname(page), workspaceRoot).some(
    (ref) => ref.raw.startsWith("/") && !existsSync(path.join(workspaceRoot, ref.relPath))
  );
}

/**
 * An HTML file of a project with a manifest that no static server would find
 * as an entry: something the project's own server renders (templates, view
 * files) before a browser sees it; or an entry whose files only that server
 * answers (`asksItsServer`). Served raw it is not the page it becomes, so no
 * static check may take it as a page.
 */
export function isServedSource(workspaceRoot: string, filePath: string): boolean {
  if (!/\.html?$/i.test(filePath)) return false;
  const resolved = resolveWorkspaceToolPath(filePath, workspaceRoot);
  if (resolved.kind === "outside") return false;
  const rel = normalizeRelPath(resolved.relative);
  if (!rel || rel === ".") return false;
  if (isDiscoverableHtmlEntry(rel)) return asksItsServer(workspaceRoot, rel);
  return detectWorkspaceManifest(workspaceRoot) !== null;
}

/**
 * Resolve an explicit HTML path to a workspace-relative entry.
 * Absolute / file:// / home paths under the root become relative — same plane as
 * path-boundary (`resolveWorkspaceToolPath`). Outside-workspace paths → null.
 */
export function resolveWorkspaceHtmlPath(
  workspaceRoot: string,
  rawHtmlPath: string
): string | null {
  const trimmed = rawHtmlPath.trim();
  if (!trimmed) return null;

  const fromFileUrl = tryWorkspaceHtmlPathFromFileUrl(workspaceRoot, trimmed);
  if (fromFileUrl) {
    const abs = path.join(path.resolve(workspaceRoot), fromFileUrl);
    return existsSync(abs) ? fromFileUrl : null;
  }

  const resolved = resolveWorkspaceToolPath(trimmed, workspaceRoot);
  if (resolved.kind === "outside") return null;
  const rel = normalizeRelPath(resolved.relative);
  if (!rel || rel === ".") return null;
  const abs = path.join(path.resolve(workspaceRoot), rel);
  if (!existsSync(abs)) return null;
  return rel;
}

function realOrSelf(target: string): string {
  try {
    return realpathSync(target);
  } catch {
    return path.resolve(target);
  }
}

/**
 * The root a page is served and read from: the workspace, or a granted folder
 * (chat project library, working folder) when an absolute page path lies in
 * one. `htmlPath` is relative to `root`; `displayPath` is the spelling results
 * report for a granted page (absolute, as the tools name grant files).
 */
export function resolveStaticPageRoot(
  workspaceRoot: string,
  htmlPath: string | undefined,
  grantRoots: readonly string[] = []
): { root: string; htmlPath?: string; displayPath?: string } {
  const raw = htmlPath?.trim().replace(/^file:\/\//i, "");
  if (!raw) return { root: workspaceRoot, ...(htmlPath ? { htmlPath } : {}) };
  const resolved = resolveWorkspaceToolPath(raw, workspaceRoot);
  if (resolved.kind === "inside") return { root: workspaceRoot, htmlPath: htmlPath! };
  const page = realOrSelf(resolved.absolute);
  for (const grant of grantRoots) {
    const rel = path.relative(realOrSelf(grant), page);
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) continue;
    return { root: grant, htmlPath: normalizeRelPath(rel), displayPath: resolved.absolute };
  }
  return { root: workspaceRoot, htmlPath: htmlPath! };
}

/**
 * Resolve an HTML entry for ephemeral static serve / smoke / browser verify.
 *
 * Discovery order (generic — AGENTS.md: no project-shaped paths as logic):
 * 1. Explicit `htmlPath` when provided (absolute / relative / file:// under root)
 * 2. Fixed candidates (`index.html`, `public/`, `dist/`, `build/`)
 * 3. One-level nested `index.html` under a top-level project folder (sorted)
 *
 * 2 and 3 leave out a page only the project's own server can show (`isServedSource`).
 */
export async function detectHtmlEntry(
  workspaceRoot: string,
  htmlPath?: string
): Promise<{ htmlPath: string; serveDir: string } | null> {
  if (htmlPath) {
    const rel = resolveWorkspaceHtmlPath(workspaceRoot, htmlPath);
    if (!rel) return null;
    const abs = path.join(path.resolve(workspaceRoot), rel);
    return { htmlPath: rel, serveDir: path.dirname(abs) };
  }
  for (const rel of FIXED_HTML_ENTRY_CANDIDATES) {
    const abs = path.join(workspaceRoot, rel);
    if (existsSync(abs) && !isServedSource(workspaceRoot, rel)) {
      return { htmlPath: rel, serveDir: path.dirname(abs) };
    }
  }
  const nested = await findWorkspaceFiles({
    workspaceRoot,
    limit: 1,
    filePattern: /^index\.html$/,
    ignoredDirs: SKIP_HTML_ENTRY_DIRS,
    accept: (rel) => isDiscoverableHtmlEntry(rel) && !isServedSource(workspaceRoot, rel)
  });
  if (nested[0]) {
    return { htmlPath: nested[0], serveDir: path.dirname(path.join(workspaceRoot, nested[0])) };
  }
  return null;
}

export function buildStaticPageUrl(port: number, htmlPath: string): string {
  const pageName = path.basename(htmlPath);
  return `http://127.0.0.1:${port}/${pageName}`;
}

/**
 * Map a workspace `file://` HTML URL to a sandbox-relative html path.
 * Playwright cannot load file: — verify must use the ephemeral http server.
 * Returns null for non-file URLs or paths outside the workspace.
 */
export function tryWorkspaceHtmlPathFromFileUrl(
  workspaceRoot: string,
  rawUrl: string
): string | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch (error) {
    noteSuppressedError("workspace-static-serve.tryWorkspaceHtmlPathFromFileUrl", error, "probe");
    return null;
  }
  if (parsed.protocol !== "file:") return null;

  let abs: string;
  try {
    abs = decodeURIComponent(parsed.pathname);
  } catch (error) {
    noteSuppressedError("workspace-static-serve.tryWorkspaceHtmlPathFromFileUrl", error, "probe");
    return null;
  }
  if (process.platform === "win32" && /^\/[A-Za-z]:/.test(abs)) {
    abs = abs.slice(1);
  }
  const root = path.resolve(workspaceRoot);
  const target = path.resolve(abs);
  if (target !== root && !target.startsWith(root + path.sep)) return null;
  if (!/\.html?$/i.test(target)) return null;
  return normalizeRelPath(path.relative(root, target));
}
