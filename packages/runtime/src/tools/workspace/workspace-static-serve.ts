import { createReadStream, existsSync, realpathSync } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import path from "node:path";
import { pipeline } from "node:stream";
import {
  DEFAULT_SCAN_IGNORED_DIRS,
  findWorkspaceFiles,
  normalizeRelPath
} from "../../workspace/workspace-scan-utils.js";
import { resolveWorkspaceToolPath } from "../../workspace/workspace-path-resolve.js";
import { isCredentialFilePath, isCredentialTemplateName } from "../../utils/redaction.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { detectWorkspaceManifest } from "../runnable-preflight.js";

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

/**
 * An HTML file of a project with a manifest that no static server would find
 * as an entry: something the project's own server renders (templates, view
 * files) before a browser sees it. Served raw it is not the page it becomes, so
 * no static check may take it as a page.
 */
export function isServedSource(workspaceRoot: string, filePath: string): boolean {
  if (!/\.html?$/i.test(filePath)) return false;
  const resolved = resolveWorkspaceToolPath(filePath, workspaceRoot);
  if (resolved.kind === "outside") return false;
  const rel = normalizeRelPath(resolved.relative);
  if (!rel || rel === "." || isDiscoverableHtmlEntry(rel)) return false;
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
    if (existsSync(abs)) {
      return { htmlPath: rel, serveDir: path.dirname(abs) };
    }
  }
  const nested = await findWorkspaceFiles({
    workspaceRoot,
    limit: 1,
    filePattern: /^index\.html$/,
    ignoredDirs: SKIP_HTML_ENTRY_DIRS,
    accept: isDiscoverableHtmlEntry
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

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".pdf": "application/pdf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".wasm": "application/wasm",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg"
};

/** Content type the static server sends for an extension (`.woff2`); undefined when unknown. */
export function staticContentType(ext: string): string | undefined {
  return CONTENT_TYPES[ext.toLowerCase()];
}

function isInside(root: string, target: string): boolean {
  return target === root || target.startsWith(root + path.sep);
}

/**
 * A request path that is never served: a hidden segment or a credential file
 * (a template such as `credentials.example.json` stays open).
 */
function isHiddenRequest(relative: string): boolean {
  return relative.split(/[\\/]+/).some((segment) => segment.startsWith("."));
}

/** A hidden segment that is not inside a `node_modules` tree (pnpm keeps its store in `.pnpm`). */
function hasHiddenSegmentOutsidePackages(relative: string): boolean {
  const segments = relative.split(/[\\/]+/).filter(Boolean);
  const packages = segments.indexOf("node_modules");
  return segments.some(
    (segment, index) => segment.startsWith(".") && (packages < 0 || index < packages)
  );
}

/** A credential file below a served root (templates such as `credentials.example.json` excepted). */
export function isServedCredentialPath(relative: string): boolean {
  const name =
    relative
      .split(/[\\/]+/)
      .filter(Boolean)
      .at(-1) ?? "";
  return isCredentialFilePath(relative) && !isCredentialTemplateName(name);
}

/** Why a request got no file: `refused` names a closed path, `missing` anything else. */
export type ServedResolution =
  | { file: string }
  | { refused: "hidden" | "credential"; spelling: "requested" | "link" }
  | { malformed: true }
  | null;

/**
 * Resolve a request path inside `root`. The requested spelling is closed when
 * it has a hidden segment or names a credential; the real target (links
 * followed) is closed when it is a credential or has a hidden segment outside
 * `node_modules`, so a pnpm link into `node_modules/.pnpm/` serves while a
 * plain-named link to `.env` or `.git/config` does not.
 * The one resolver every request-path-fed read of the static server goes through.
 */
export async function inspectServedFile(root: string, urlPath: string): Promise<ServedResolution> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath.split("?")[0]!.split("#")[0]!);
  } catch (error) {
    noteSuppressedError("workspace-static-serve.resolveServedFile", error, "probe");
    return { malformed: true };
  }
  const segments = decoded.split("/").filter(Boolean);
  const requested = segments.join("/");
  if (isHiddenRequest(requested)) return { refused: "hidden", spelling: "requested" };
  if (isServedCredentialPath(requested)) return { refused: "credential", spelling: "requested" };
  const realRoot = await realpath(root);
  let candidate = path.resolve(realRoot, ...segments);
  if (!isInside(realRoot, candidate)) return null;
  try {
    candidate = await realpath(candidate);
    if (!isInside(realRoot, candidate)) return null;
    const info = await stat(candidate);
    const file = info.isDirectory()
      ? await realpath(path.join(candidate, "index.html"))
      : candidate;
    if (!isInside(realRoot, file)) return null;
    const realRelative = path.relative(realRoot, file);
    if (isServedCredentialPath(realRelative)) return { refused: "credential", spelling: "link" };
    if (hasHiddenSegmentOutsidePackages(realRelative))
      return { refused: "hidden", spelling: "link" };
    return (await stat(file)).isFile() ? { file } : null;
  } catch (error) {
    noteSuppressedError("workspace-static-serve.resolveServedFile-2", error, "probe");
    return null;
  }
}

/** The file a request resolves to; null when absent, outside the root or closed. */
export async function resolveServedFile(root: string, urlPath: string): Promise<string | null> {
  const served = await inspectServedFile(root, urlPath);
  return served && "file" in served ? served.file : null;
}

/** A running loopback static server. */
export interface StaticServer {
  readonly port: number;
  readonly origin: string;
  close(): Promise<void>;
}

/**
 * True when the `Host` header names this loopback server by one of its own
 * loopback spellings. A page on a rebound DNS name reaches the socket with its
 * own name in `Host`, so anything else is refused.
 */
export function isLoopbackHostHeader(host: string | undefined, port: number): boolean {
  if (!host) return false;
  return [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`].includes(host.toLowerCase());
}

/**
 * Why a loopback server turns a request away before reading it: `host` is a
 * `Host` that is not one of its own loopback spellings (DNS rebinding),
 * `site` a browser fetch another site initiated (`Sec-Fetch-Site` cross-site or
 * same-site), which could read a served script's globals. `none` (typed URL),
 * `same-origin` and an absent header (non-browser clients) pass. The one guard
 * every loopback HTTP server that serves a browser goes through.
 */
export function loopbackRequestRefusal(
  headers: { host?: string | undefined; "sec-fetch-site"?: string | string[] | undefined },
  port: number
): "host" | "site" | null {
  if (!isLoopbackHostHeader(headers.host, port)) return "host";
  const site = headers["sec-fetch-site"];
  if (site === undefined || site === "none" || site === "same-origin") return null;
  return "site";
}

/**
 * Serve `serveDir` on 127.0.0.1, in process, on a port the OS picks — ready
 * when the promise resolves (no startup deadline, no free-port race, no
 * python3). Refuses paths outside the directory (real path, symlinks
 * included) and every hidden segment (`.env`, `.git`). Shared by browser
 * verify, the web smoke check and the browser pane's local files; it
 * avoids a spawned `python3 -m http.server` polled against a deadline, which
 * fails now and then for reasons a deadline cannot fix. `onServed` hears every
 * file a GET delivered.
 */
export async function startStaticServer(
  serveDir: string,
  onServed?: (file: string) => void
): Promise<StaticServer> {
  const root = path.resolve(serveDir);
  let port = 0;
  const server: Server = createServer((req, res) => {
    const turnedAway = loopbackRequestRefusal(req.headers, port);
    if (turnedAway) {
      res
        .writeHead(403, { "content-type": "text/plain; charset=utf-8" })
        .end(turnedAway === "host" ? "Forbidden host" : "Forbidden site");
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405).end();
      return;
    }
    void inspectServedFile(root, req.url ?? "/").then((served) => {
      if (served && "malformed" in served) {
        res.writeHead(400, { "content-type": "text/plain; charset=utf-8" }).end("Bad request");
        return;
      }
      if (!served || !("file" in served)) {
        // A closed link target answers like a missing file: naming it would confirm the link exists.
        const refusal =
          served && "spelling" in served && served.spelling === "requested"
            ? `Not served: ${served.refused} path`
            : "Not found";
        res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end(refusal);
        return;
      }
      const file = served.file;
      const type = CONTENT_TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream";
      res.writeHead(200, {
        "content-type": type,
        "cache-control": "no-store",
        "cross-origin-resource-policy": "same-origin"
      });
      if (req.method === "HEAD") {
        res.end();
        return;
      }
      onServed?.(file);
      // pipeline closes the file when the client goes away; a bare pipe() would keep the fd open.
      pipeline(createReadStream(file), res, (error) => {
        if (error) noteSuppressedError("workspace-static-serve.serve", error, "best-effort");
      });
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  server.unref();
  const address = server.address();
  port = typeof address === "object" && address ? address.port : 0;
  return {
    port,
    origin: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      })
  };
}
