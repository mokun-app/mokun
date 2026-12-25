import path from "node:path";
import { normalizeProjectPath } from "./path-roles.js";
import { resolveWorkspaceToolPath } from "../../workspace/workspace-path-resolve.js";

/** Leaf names that are browser/runtime noise, not project files. */
const NOISE_ROOT_FILES = new Set(["sw.js", "service-worker.js", "favicon.ico", "robots.txt"]);

const FILE_EXTENSION_RE =
  /\.(?:tsx?|jsx?|mjs|cjs|json|ya?ml|md|css|scss|sass|less|html?|svg|prisma|rb|py|rs|go|swift|kt|java|sh|sql|toml|lock)$/i;

/** A bare single-segment script name (`Node.js`, `three.js`) names a library in prose, not a file. */
const BARE_LIBRARY_NAME_RE = /^[A-Za-z0-9]+\.js$/;

export interface MapPathSanitizeResult {
  path: string | null;
  reason?: string;
}

function stripQuotes(raw: string): string {
  return raw.trim().replace(/^['"]|['"]$/g, "");
}

/** True when the path leaf looks like a source file (not a directory name). */
export function pathLeafLooksLikeFile(relPath: string): boolean {
  const base = path.posix.basename(normalizeProjectPath(relPath));
  if (!base || base === "." || base === "..") return false;
  return FILE_EXTENSION_RE.test(base);
}

export function isNoiseMapPath(relPath: string): boolean {
  const p = normalizeProjectPath(relPath);
  if (!p || p === "." || p.startsWith("..")) return true;
  if (p.startsWith("/")) return true;
  if (/^(?:node_modules|\.next|dist|build|coverage)(?:\/|$)/i.test(p)) return true;
  const base = path.posix.basename(p);
  if (NOISE_ROOT_FILES.has(base)) return true;
  if (/^package-lock\.json$/i.test(base) && p.includes("/")) return true;
  return false;
}

/**
 * Normalize and validate a path for project-map entries.
 * Returns null when the path must not be planned or synced.
 */
export function sanitizeMapPath(relPath: string, workspaceRoot?: string): MapPathSanitizeResult {
  const raw = stripQuotes(relPath);
  if (!raw.trim()) return { path: null, reason: "empty" };

  let candidate = raw;
  if (path.isAbsolute(raw) || /^[a-zA-Z]:[\\/]/.test(raw)) {
    if (!workspaceRoot) {
      return { path: null, reason: "absolute-or-outside-workspace" };
    }
    const resolved = resolveWorkspaceToolPath(raw, workspaceRoot);
    if (resolved.kind === "outside") {
      return { path: null, reason: "absolute-or-outside-workspace" };
    }
    candidate = resolved.relative;
  }

  const normalized = normalizeProjectPath(candidate);
  if (isNoiseMapPath(normalized)) {
    return { path: null, reason: "noise-path" };
  }

  if (normalized.includes("://")) {
    return { path: null, reason: "url-not-path" };
  }

  return { path: normalized };
}

export function filterPlannableMapPaths(paths: string[], workspaceRoot?: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const relPath of paths) {
    const result = sanitizeMapPath(relPath, workspaceRoot);
    if (!result.path || seen.has(result.path)) continue;
    seen.add(result.path);
    out.push(result.path);
  }
  return out;
}

export function isLikelyRealProjectPath(candidate: string): boolean {
  const result = sanitizeMapPath(candidate);
  return result.path !== null && !BARE_LIBRARY_NAME_RE.test(result.path);
}

/** File paths mentioned in user text — one owner. */
export const MENTIONED_FILE_PATH_RE =
  /(?:^|[\s(`"'])([\w@./-]+\.(?:tsx|ts|jsx|mjs|cjs|json|yaml|yml|md|scss|css|html|svelte|vue|swift|py|rs|go|prisma|js))/gi;
