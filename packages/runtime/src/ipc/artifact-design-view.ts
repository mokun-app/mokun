/**
 * `GET /api/artifacts/<sessionId>/<ref>?view=design[&version=<runId>|&draft=1]` — a
 * design page for the native Design preview (Mac WKWebView, Tauri iframe):
 *
 * - an HTML page gets the design preview agent injected
 *   (`design-preview-agent/`, an inline `<script data-mokun-design-preview>`
 *   at the end of `<head>`; the artifact CSP allows inline scripts);
 * - `version` (a `runId` from `listDesignPageVersions`) serves that earlier
 *   state's bytes at the page's own URL, so its relative assets
 *   (`design-system/tokens.css`, fonts, images) resolve from the page folder;
 * - `draft=1` asks for the newest state of the page: while the chat's model is
 *   still writing it, the draft of that write (`design/design-page-draft.ts`,
 *   served even before the file exists), else the file itself; with `source=1`
 *   it answers the end of that write's raw source as plain text instead, for a
 *   client that has nothing to render yet (a script still streaming).
 *
 * Every client loads design pages only through this route and sends `view=design`
 * on every request of the shown page's folder: an asset is served as the plain
 * route serves it, and a page reached by a link gets the agent too (the agent
 * boots only in the shown page's frame, never in a frame the page embeds).
 * `version` belongs to the page the client opened, never to a link target.
 */

import fs from "node:fs";

import { noteSuppressedError } from "../utils/unknown-error.js";
import { designDraftOf, type DesignPageDraft } from "../design/design-page-draft.js";
import { DESIGN_PREVIEW_AGENT_BUNDLE } from "../tools/design-preview-agent-bundle.generated.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";
import {
  artifactFsPath,
  artifactMimeType,
  readArtifactFile,
  resolveArtifactFile,
  serveArtifactRequest,
  type ArtifactFileRequest,
  type ArtifactFileScope,
  type ArtifactFileResponse
} from "./artifact-files.js";

/**
 * Characters of the streamed source's end the source view serves: a client shows
 * a couple of dozen lines, each clipped well under this share.
 * @provenance derived
 */
export const DESIGN_DRAFT_SOURCE_TAIL_CHARS = 4_096;

/** The `<script>` attribute (`DESIGN_PREVIEW_SCRIPT_ATTRIBUTE` in the agent's protocol). */
export const DESIGN_PREVIEW_SCRIPT_ATTRIBUTE = "data-mokun-design-preview";

export interface DesignViewQuery {
  /** A `runId` of `listDesignPageVersions`; absent = the current page. */
  version?: string;
  /** The newest state of the page: the draft of a write in progress, else the file. */
  draft?: true;
  /** With `draft`: the end of the write's raw source as plain text, not the rendered page. */
  source?: true;
}

/** An earlier state of a file (the checkpoint plane's `fileVersions` row). */
export interface DesignPageVersion {
  runId: string;
  snapshotPath?: string;
}

function isSymlink(file: string): boolean {
  try {
    return fs.lstatSync(file).isSymbolicLink();
  } catch (error) {
    noteSuppressedError("artifact-design-view.isSymlink", error, "probe");
    return true;
  }
}

function first(value: unknown): string | undefined {
  const raw: unknown = Array.isArray(value) ? value[0] : value;
  return typeof raw === "string" && raw.length > 0 ? raw : undefined;
}

/** `{view: "design", version?}` from a parsed query; null when the request is no design view. */
export function parseDesignViewQuery(query: Record<string, unknown>): DesignViewQuery | null {
  if (first(query.view) !== "design") return null;
  if (first(query.draft) === "1") {
    return first(query.source) === "1" ? { draft: true, source: true } : { draft: true };
  }
  const version = first(query.version);
  return version ? { version } : {};
}

/**
 * The agent bundle as an inline script. `</script` cannot occur unescaped
 * inside a script element; `<\/` means `</` in every JS string, template and
 * regex context the minified bundle can hold it in.
 */
function agentScriptTag(): string {
  const body = DESIGN_PREVIEW_AGENT_BUNDLE.replace(/<\/(script)/gi, "<\\/$1");
  return `<script ${DESIGN_PREVIEW_SCRIPT_ATTRIBUTE}>${body}</script>`;
}

/** The page with the agent at the end of `<head>` (else before `<body>`, else first). */
export function injectDesignPreviewAgent(html: string): string {
  const tag = agentScriptTag();
  const headClose = /<\/head\s*>/i.exec(html);
  if (headClose) return html.slice(0, headClose.index) + tag + html.slice(headClose.index);
  const bodyOpen = /<body[\s>]/i.exec(html);
  if (bodyOpen) return html.slice(0, bodyOpen.index) + tag + html.slice(bodyOpen.index);
  const htmlOpen = /<html[^>]*>/i.exec(html);
  if (htmlOpen) {
    const end = htmlOpen.index + htmlOpen[0].length;
    return html.slice(0, end) + tag + html.slice(end);
  }
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
  const at = doctype ? doctype[0].length : 0;
  return html.slice(0, at) + tag + html.slice(at);
}

/** The last {@link DESIGN_DRAFT_SOURCE_TAIL_CHARS} of the source, never starting inside a surrogate pair. */
function sourceTail(source: string): string {
  if (source.length <= DESIGN_DRAFT_SOURCE_TAIL_CHARS) return source;
  let start = source.length - DESIGN_DRAFT_SOURCE_TAIL_CHARS;
  const unit = source.charCodeAt(start);
  if (unit >= 0xdc00 && unit <= 0xdfff) start += 1;
  return source.slice(start);
}

/**
 * Serve a design view: the page (or one of its versions) with the agent
 * injected; anything that is not HTML is served as the plain route does.
 */
export function serveDesignViewRequest(
  scope: ArtifactFileScope,
  request: ArtifactFileRequest,
  query: DesignViewQuery,
  versionsOf: (fileAbs: string) => DesignPageVersion[],
  draftOf: (ref: string) => string | null = () => null,
  draftSourceOf: (ref: string) => string | null = () => null
): ArtifactFileResponse {
  if (query.draft && query.source && request.relPath !== null) {
    const source = draftSourceOf(request.relPath);
    return source === null
      ? { kind: "error", status: 404, message: "No draft of this page" }
      : {
          kind: "file",
          body: Buffer.from(sourceTail(source), "utf8"),
          mimeType: artifactMimeType(".txt")
        };
  }
  let response: ArtifactFileResponse;
  const draft = query.draft && request.relPath !== null ? draftOf(request.relPath) : null;
  if (draft !== null) {
    response = {
      kind: "file",
      body: Buffer.from(draft, "utf8"),
      mimeType: artifactMimeType(".html")
    };
  } else if (query.version && request.relPath !== null) {
    let abs: string;
    try {
      abs = resolveArtifactFile(scope, request.sessionId, request.relPath);
    } catch {
      return { kind: "error", status: 404, message: "Not a file of this chat" };
    }
    const version = versionsOf(abs).find((entry) => entry.runId === query.version);
    if (!version?.snapshotPath || isSymlink(version.snapshotPath)) {
      return { kind: "error", status: 404, message: "Version not found" };
    }
    response = readArtifactFile(version.snapshotPath, abs);
  } else {
    response = serveArtifactRequest(scope, request);
  }
  if (response.kind !== "file" || !response.mimeType.startsWith("text/html")) return response;
  return {
    ...response,
    body: Buffer.from(injectDesignPreviewAgent(response.body.toString("utf8")), "utf8")
  };
}

/** A page's earlier versions in the chat that owns it (focused, live, or opened for the read). */
export function designPageVersionsOf(
  deps: Pick<IpcServerDeps, "store" | "checkpointManager" | "sessionDeps" | "openSessionDeps">,
  sessionId: string,
  fileAbs: string
): DesignPageVersion[] {
  if (deps.store.getState().sessionId === sessionId) {
    return deps.checkpointManager?.fileVersions?.(fileAbs) ?? [];
  }
  const live = deps.sessionDeps?.(sessionId);
  if (live) return live.checkpointManager?.fileVersions?.(fileAbs) ?? [];
  const opened = deps.openSessionDeps?.(sessionId);
  try {
    return opened?.deps.checkpointManager?.fileVersions?.(fileAbs) ?? [];
  } finally {
    opened?.release();
  }
}

/** The draft holder of a session writing now (the focused or a live one); null without one. */
function chatDesignDraft(
  deps: Pick<IpcServerDeps, "store" | "sessionDeps">,
  sessionId: string
): DesignPageDraft | null {
  const store =
    deps.store.getState().sessionId === sessionId
      ? deps.store
      : deps.sessionDeps?.(sessionId)?.store;
  return store ? designDraftOf(store) : null;
}

/**
 * The ref a route path names in a draft holder: a chat file's own ref, or for
 * an `@fs/` file the workspace-relative path the write step publishes (code
 * surface, `.mokun/mockups/…`).
 */
function draftRefOf(draft: DesignPageDraft, routePath: string): string | null {
  const abs = artifactFsPath(routePath);
  return abs === null ? routePath : draft.refOfFile(abs);
}

/** The draft HTML of a page the session is writing now; null without one. */
export function designDraftHtmlOf(
  deps: Pick<IpcServerDeps, "store" | "sessionDeps">,
  sessionId: string,
  routePath: string
): string | null {
  const draft = chatDesignDraft(deps, sessionId);
  const ref = draft ? draftRefOf(draft, routePath) : null;
  return draft && ref !== null ? draft.html(ref) : null;
}

/** The raw streamed source of a page the session is writing now; null without one. */
export function designDraftSourceOf(
  deps: Pick<IpcServerDeps, "store" | "sessionDeps">,
  sessionId: string,
  routePath: string
): string | null {
  const draft = chatDesignDraft(deps, sessionId);
  const ref = draft ? draftRefOf(draft, routePath) : null;
  return draft && ref !== null ? draft.source(ref) : null;
}
