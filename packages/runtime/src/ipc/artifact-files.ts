/**
 * Chat file service for `GET /api/artifacts/...` — the HTTP twin of the
 * `listChatFiles` action for clients that fetch bytes over the authenticated
 * IPC server (iOS companion, the Tauri bridge):
 *
 *   GET /api/artifacts/<sessionId>                    → JSON listing
 *   GET /api/artifacts/<sessionId>/artifacts/x.html   → file bytes
 *   GET /api/artifacts/<sessionId>/library/x/x.html   → project library file
 *   GET /api/artifacts/<sessionId>/@fs/Users/me/site/index.html
 *                                                     → a file of the chat's
 *                                                       working folder / grants
 *
 * Refs follow `chat/chat-files.ts` (artifacts/, skill_output/, uploads/ of the
 * session root; library/ of the project). A session can live under several
 * project roots when runtime processes share it; lookup tries them in order.
 * `@fs/<absolute path>` names any other file the session may preview — only
 * inside the session's own roots (`artifactFileScopeFor`) — so a page outside
 * the chat folder renders with its relative assets through the route too. Traversal and symlink escapes are rejected against the
 * realpath of the root.
 */

import fs from "node:fs";
import type { OutgoingHttpHeaders } from "node:http";
import path from "node:path";

import {
  ARTIFACT_INERT_CSP,
  artifactResponseCsp,
  isRenderedArtifactMime
} from "../tools/artifact/artifact-network-policy.js";
import {
  listChatFiles,
  resolveChatFileAcrossRoots,
  type ChatFileEntry
} from "../chat/chat-files.js";
import { CHATS_DIR, chatSessionRoot } from "../chat/chat-session-layout.js";
import { isValidSessionId } from "../chat/session-id.js";
import { canonicalizeFsPath, relativeInside } from "../tools/workspace-write/path-identity.js";
import { docxWithTableWidths } from "../tools/office-edit/docx-table-grid.js";
import { staticContentType } from "../tools/workspace/workspace-static-serve.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { resolveFileInRoots } from "./document-preview.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";

export const MAX_ARTIFACT_FILE_BYTES = 10 * 1024 * 1024; // @provenance cap

/** First ref segment of a file outside the chat's own folders: `@fs/<absolute path>`. */
export const ARTIFACT_FS_AREA = "@fs";

/** Where a session's files may come from. */
export interface ArtifactFileScope {
  /** The session's chat project roots, canonical first; empty outside a chat runtime. */
  projectRoots: readonly string[];
  /**
   * An `@fs/` file the session may preview: its resolved path, or null when it
   * is outside the session's folders. Absent = `@fs/` refs are refused.
   */
  resolveGrantedFile?: (abs: string) => string | null;
}

/**
 * Whether the runtime knows this session: it is focused or live, has granted
 * or project folders, or already owns a chat folder. A made-up id is none.
 */
function artifactSessionKnown(
  deps: Pick<IpcServerDeps, "store" | "sessionDeps">,
  sessionId: string,
  projectRoots: readonly string[],
  previewRoots: readonly string[]
): boolean {
  return (
    previewRoots.length > 0 ||
    deps.store.getState().sessionId === sessionId ||
    Boolean(deps.sessionDeps?.(sessionId)) ||
    projectRoots.some((root) => fs.existsSync(chatSessionRoot(root, sessionId)))
  );
}

/**
 * A file in the chat folder of another session of the same project, judged
 * against the project roots by canonical identity: a case variant of `chats/`
 * or of the owner id, a path through an alias, and a granted folder that merely
 * contains the project all land in the same place.
 */
function inForeignChatFolder(
  projectRoots: readonly string[],
  sessionId: string,
  target: string
): boolean {
  const subject = canonicalizeFsPath(target);
  return projectRoots.some((root) => {
    const rel = relativeInside(canonicalizeFsPath(root), subject);
    const [top, owner] = rel?.split(path.sep) ?? [];
    return (
      top?.toLowerCase() === CHATS_DIR &&
      owner !== undefined &&
      isValidSessionId(owner) &&
      owner.toLowerCase() !== sessionId.toLowerCase()
    );
  });
}

/**
 * A session's scope: its chat project roots, and for `@fs/` refs only the
 * session's own roots — its project folder, working folder and grants (a code
 * session also its workspace), never a chat runtime's shared workspace root,
 * another chat's folder or a dotfile outside `.mokun/mockups/`. An unknown
 * session gets an empty scope.
 */
export function artifactFileScopeFor(
  deps: Pick<
    IpcServerDeps,
    "resolveChatProjectRoots" | "getPreviewRoots" | "store" | "sessionDeps"
  >,
  sessionId: string
): ArtifactFileScope {
  const projectRoots = deps.resolveChatProjectRoots?.(sessionId) ?? [];
  const previewRoots = deps.getPreviewRoots?.(sessionId) ?? [];
  if (!artifactSessionKnown(deps, sessionId, projectRoots, previewRoots)) {
    return { projectRoots: [] };
  }
  return {
    projectRoots,
    resolveGrantedFile: (abs) => {
      const resolved = resolveFileInRoots(abs, previewRoots, { denyHidden: true });
      if (!resolved.ok || inForeignChatFolder(projectRoots, sessionId, resolved.target)) {
        return null;
      }
      return resolved.target;
    }
  };
}

/**
 * The absolute path an `@fs/` ref names (`@fs/Users/me/a.html` → `/Users/me/a.html`,
 * on Windows `@fs/C:/x/a.html` → `C:\x\a.html`); null for any other ref.
 */
export function artifactFsPath(
  relPath: string,
  platform: NodeJS.Platform = process.platform
): string | null {
  const segments = relPath.split("/");
  if (segments[0] !== ARTIFACT_FS_AREA || segments.length < 2) return null;
  const rest = segments.slice(1);
  if (platform === "win32") {
    if (!/^[A-Za-z]:$/.test(rest[0] ?? "") || rest.length < 2) return null;
    return path.win32.join(`${rest[0]}\\`, ...rest.slice(1));
  }
  return path.posix.join("/", ...rest);
}

/**
 * The absolute file a ref stands for: a chat file (session areas, library), or
 * for `@fs/` a chat file first and else a file the session may preview. Throws
 * when the ref names neither.
 */
export function resolveArtifactFile(
  scope: ArtifactFileScope,
  sessionId: string,
  relPath: string
): string {
  const roots = scope.projectRoots.filter((root) => typeof root === "string" && root.length > 0);
  const fsPath = artifactFsPath(relPath);
  if (relPath.split("/")[0] === ARTIFACT_FS_AREA && fsPath === null) {
    throw new Error("Not an absolute path");
  }
  if (fsPath !== null) {
    if (roots.length > 0) {
      try {
        const chatFile = resolveChatFileAcrossRoots(roots, sessionId, fsPath).abs;
        if (fs.existsSync(chatFile)) return chatFile;
      } catch (error) {
        // Not a chat file: the session's previewable folders decide below.
        noteSuppressedError("artifact-files.resolveArtifactFile", error, "probe");
      }
    }
    const granted = scope.resolveGrantedFile?.(fsPath) ?? null;
    if (granted === null) throw new Error("Not a file of this chat's folders");
    return granted;
  }
  return resolveChatFileAcrossRoots(roots, sessionId, relPath).abs;
}

/**
 * Artifact-specific types; every other web type (scripts, fonts, media, wasm)
 * comes from the static server's table — local scripts and fonts must not
 * arrive as octet-stream behind `nosniff`.
 */
const ARTIFACT_MIME_BY_EXT: Record<string, string> = {
  ".md": "text/markdown; charset=utf-8",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
};

/** Content type of a chat file by extension (`.html`, not `html`); octet-stream when unknown. */
export function artifactMimeType(ext: string): string {
  const key = ext.toLowerCase();
  return ARTIFACT_MIME_BY_EXT[key] ?? staticContentType(key) ?? "application/octet-stream";
}

/** Headers of the route's JSON answers (listing, errors): inert whatever a client navigates to. */
export const ARTIFACT_JSON_HEADERS: OutgoingHttpHeaders = {
  "Content-Type": "application/json",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": ARTIFACT_INERT_CSP
};

/**
 * Headers for a served artifact file: every response carries a policy, so no
 * type is navigable without one — a page may not phone home when opened
 * (prompt-injection exfil containment), anything else renders nothing active;
 * nosniff keeps a .txt from rendering as HTML. Assets carry `Access-Control-Allow-Origin: *`: fonts of a
 * design page shown in an opaque-origin (sandboxed) iframe are CORS requests —
 * the route still needs the token. A design view swaps versions at one URL,
 * so it is never cached.
 */
export function artifactFileHeaders(
  mimeType: string,
  length: number,
  options: { designView?: boolean } = {}
): OutgoingHttpHeaders {
  return {
    "Content-Type": mimeType,
    "Content-Length": length,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": artifactResponseCsp(mimeType),
    ...(isRenderedArtifactMime(mimeType) ? {} : { "Access-Control-Allow-Origin": "*" }),
    ...(options.designView ? { "Cache-Control": "no-store" } : {})
  };
}

export interface ArtifactFileRequest {
  sessionId: string;
  /** Chat file ref (`artifacts/...`, `library/...`), or null for a listing. */
  relPath: string | null;
}

export type ArtifactFileResponse =
  | { kind: "file"; body: Buffer; mimeType: string }
  | { kind: "list"; entries: ChatFileEntry[] }
  | { kind: "error"; status: number; message: string };

/** Parse `/api/artifacts/<sessionId>[/<rel path>]`; null when the shape is invalid. */
export function parseArtifactRequestPath(pathname: string): ArtifactFileRequest | null {
  const prefix = "/api/artifacts/";
  if (!pathname.startsWith(prefix)) return null;
  const rest = pathname.slice(prefix.length);
  const slash = rest.indexOf("/");
  const rawSession = slash === -1 ? rest : rest.slice(0, slash);
  let sessionId: string;
  try {
    sessionId = decodeURIComponent(rawSession);
  } catch (error) {
    noteSuppressedError("artifact-files.parseArtifactRequestPath", error, "probe");
    return null;
  }
  if (!isValidSessionId(sessionId)) return null;
  if (slash === -1 || slash === rest.length - 1) return { sessionId, relPath: null };

  const segments: string[] = [];
  for (const rawSegment of rest.slice(slash + 1).split("/")) {
    let segment: string;
    try {
      segment = decodeURIComponent(rawSegment);
    } catch (error) {
      noteSuppressedError("artifact-files.parseArtifactRequestPath-2", error, "probe");
      return null;
    }
    if (!segment || segment === "." || segment === "..") return null;
    if (segment.includes("\\") || segment.includes("\0") || segment.includes("/")) return null;
    segments.push(segment);
  }
  return { sessionId, relPath: segments.join("/") };
}

export function serveArtifactRequest(
  scope: ArtifactFileScope,
  request: ArtifactFileRequest,
  maxBytes: number = MAX_ARTIFACT_FILE_BYTES
): ArtifactFileResponse {
  if (request.relPath === null) {
    const roots = scope.projectRoots.filter((root) => typeof root === "string" && root.length > 0);
    return { kind: "list", entries: listAcrossRoots(roots, request.sessionId) };
  }

  let abs: string;
  try {
    abs = resolveArtifactFile(scope, request.sessionId, request.relPath);
  } catch {
    return { kind: "error", status: 404, message: "Not a file of this chat" };
  }
  return readArtifactFile(abs, abs, maxBytes);
}

/** The bytes of the regular file at `bytesAbs`, typed by the extension of `typeAbs`, within the size cap. */
export function readArtifactFile(
  bytesAbs: string,
  typeAbs: string,
  maxBytes: number = MAX_ARTIFACT_FILE_BYTES
): ArtifactFileResponse {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(bytesAbs);
  } catch {
    return { kind: "error", status: 404, message: "Artifact not found" };
  }
  if (!stat.isFile()) return { kind: "error", status: 404, message: "Artifact not found" };
  if (stat.size > maxBytes) {
    const mb = Math.round(stat.size / (1024 * 1024));
    return { kind: "error", status: 413, message: `Artifact too large (${mb}MB)` };
  }
  const ext = path.extname(typeAbs);
  const body = fs.readFileSync(bytesAbs);
  return {
    kind: "file",
    // Clients hand a .docx straight to QuickLook, which needs real table widths.
    body: ext.toLowerCase() === ".docx" ? docxWithTableWidths(body) : body,
    mimeType: artifactMimeType(ext)
  };
}

/** Union listing over all roots; the first root providing a path wins. */
function listAcrossRoots(roots: string[], sessionId: string): ChatFileEntry[] {
  const seen = new Map<string, ChatFileEntry>();
  for (const root of roots) {
    for (const entry of listChatFiles(root, sessionId).entries) {
      if (!seen.has(entry.path)) seen.set(entry.path, entry);
    }
  }
  return [...seen.values()].sort((a, b) => b.modifiedAt - a.modifiedAt);
}
