/**
 * `GET /api/artifacts/<sessionId>/<ref>?export=<format>` — an HTML chat
 * artifact as a download (`tools/artifact/artifact-export.ts`; formats
 * `ARTIFACT_EXPORT_FORMATS`). Video formats take `duration` (s), `fps` and
 * `device` (`tools/artifact/artifact-video.ts`); a client that hangs up cancels the
 * filming. A finished export may carry `X-Mokun-Export-Note` (report-only:
 * `image-only-slides=2,5` = those slides of a `pptx` stayed pictures; `missing-fonts=A,B` =
 * those typefaces (URI-encoded) could not be embedded in it; `chart-fallbacks=3:data,5:kind` =
 * declared charts (slide:reason) that stayed pictures; `table-fallbacks=2:content,4:paint` =
 * tables (slide:reason) that stayed text boxes and pictures; `template=<file>`,
 * `template-layout-fallbacks=2,5`, `template-letterboxed=4:3` = the deck was built on the
 * project's PowerPoint template, these slides sat on its blank layout, its slides are
 * centred in a frame of another ratio; pairs joined by `;`). Beside it,
 * `X-Mokun-Export-Note-Text` is the same remark as one line in the request's
 * `X-Mokun-Ui-Locale`, percent-encoded UTF-8 (a header is ASCII). Same auth, same ref grammar and root resolution as the plain
 * artifact route; the bytes go to the client, never into the chat folder. A `pptx` export of a
 * project whose design system came from a PowerPoint template builds on that template
 * (`design/project-export-template.ts`). An `@fs/<abs>` page the session may preview (a code
 * session's `.mokun/mockups/` page, a page of its workspace; `artifactFileScopeFor`) exports
 * the same stills from its own folder; it has no chat artifact folder, so `zip`, `pptx` and
 * `pptx_image` are refused (400).
 *
 * `export=wav` is the sound a motion page declares (`tools/artifact/artifact-motion-sound.ts`); the page's own
 * preview plays the same file from `<page path>.mokun-sound.wav` (`serveArtifactSoundtrack`, served
 * inline with byte ranges so the page's `<audio>` can seek), under the page's own scope.
 * Video notes add `sound-skipped=opus|encoder|failed` (the file is silent).
 */

import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";

import { ARTIFACT_INERT_CSP } from "../tools/artifact/artifact-network-policy.js";
import { promotionUnit, resolveChatFileAcrossRoots } from "../chat/chat-files.js";
import {
  CHAT_ARTIFACTS_DIR,
  CHAT_LIBRARY_DIR,
  CHAT_SKILL_OUTPUT_DIR,
  CHAT_UPLOADS_DIR,
  chatProjectLibraryRoot,
  chatSessionRoot
} from "../workspace/chat-session-layout.js";
import { SOUNDTRACK_SUFFIX } from "../tools/artifact/artifact-motion-sound.js";
import {
  ARTIFACT_EXPORT_FORMATS,
  exportHtmlArtifact,
  isArtifactExportFormat
} from "../tools/artifact/artifact-export.js";
import { readProjectExportTemplate } from "../design/project-export-template.js";
import { parseVideoExportQuery } from "../tools/artifact/artifact-video.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import {
  resolveDisplayLocale,
  UI_LOCALE_HEADER,
  type DisplayLocale
} from "../utils/display-locale.js";
import { renderBasePhrase } from "../display-catalog/render-phrase.js";
import { renderStepPhrase } from "../display-catalog/step-phrases.js";
import type { DisplayPhrase } from "../contracts/presentation-types.js";
import {
  ARTIFACT_FS_AREA,
  ARTIFACT_JSON_HEADERS,
  artifactFileScopeFor,
  parseArtifactRequestPath,
  resolveArtifactFile
} from "./artifact-files.js";
import { zipLoosePage } from "./artifact-loose-zip.js";
import { errorTextFor } from "./companion-error-text.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";

function sendJson(res: ServerResponse, status: number, body: { error: string }): void {
  res.writeHead(status, ARTIFACT_JSON_HEADERS);
  res.end(JSON.stringify({ error: errorTextFor(res, body.error) }));
}

const AREA_ROOTS: readonly string[] = [
  CHAT_ARTIFACTS_DIR,
  CHAT_SKILL_OUTPUT_DIR,
  CHAT_UPLOADS_DIR,
  CHAT_LIBRARY_DIR
];

/** A page that sits directly in a chat area, not in a folder of its own. */
function isLoosePage(ref: string): boolean {
  return AREA_ROOTS.includes(path.posix.dirname(ref));
}

async function serveFsPageExport(
  deps: Parameters<typeof serveArtifactExport>[0],
  sessionId: string,
  relPath: string,
  format: string,
  query: Parameters<typeof serveArtifactExport>[2],
  res: ServerResponse
): Promise<void> {
  if (!FS_PAGE_FORMATS.includes(format)) {
    return sendJson(res, 400, {
      error: `a page outside the chat folders exports ${FS_PAGE_FORMATS.join(", ")}`
    });
  }
  let abs: string;
  try {
    abs = resolveArtifactFile(
      artifactFileScopeFor(deps as IpcServerDeps, sessionId),
      sessionId,
      relPath
    );
  } catch {
    return sendJson(res, 404, { error: "Not found" });
  }
  const hangUp = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) hangUp.abort();
  });
  try {
    const result = await exportHtmlArtifact(
      abs,
      format as "pdf" | "png" | "html",
      path.dirname(abs),
      { ...parseVideoExportQuery(query), signal: hangUp.signal }
    );
    if (hangUp.signal.aborted) return;
    if (!result.ok) return sendJson(res, result.status, { error: result.message });
    res.writeHead(200, {
      "Content-Type": result.mimeType,
      "Content-Length": result.body.length,
      "Content-Disposition": attachmentDisposition(result.filename),
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": ARTIFACT_INERT_CSP
    });
    res.end(result.body);
  } catch (error) {
    if (hangUp.signal.aborted) return;
    sendJson(res, 500, { error: unknownErrorMessage(error) });
  }
}

/** RFC 6266 attachment header with an ASCII fallback and the UTF-8 name. */
export function attachmentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

/** Stills a page outside the chat folders can export: no artifact folder to zip, no deck stage to rebuild. */
const FS_PAGE_FORMATS: readonly string[] = ["pdf", "png", "html"];

export async function serveArtifactExport(
  deps: Pick<IpcServerDeps, "resolveChatProjectRoots"> &
    Partial<Pick<IpcServerDeps, "getPreviewRoots" | "store" | "sessionDeps">>,
  pathname: string,
  query: { export?: unknown; duration?: unknown; fps?: unknown; device?: unknown },
  res: ServerResponse,
  /** The request, for the language of the note's sentences. */
  req?: Pick<IncomingMessage, "headers">
): Promise<void> {
  const format: unknown = Array.isArray(query.export) ? query.export[0] : query.export;
  const request = parseArtifactRequestPath(pathname);
  const roots = request ? (deps.resolveChatProjectRoots?.(request.sessionId) ?? []) : [];
  const fsPage = request?.relPath?.split("/")[0] === ARTIFACT_FS_AREA;
  if (!request?.relPath || (roots.length === 0 && !fsPage)) {
    return sendJson(res, 404, { error: "Not found" });
  }
  if (!isArtifactExportFormat(format)) {
    return sendJson(res, 400, {
      error: `export must be one of ${ARTIFACT_EXPORT_FORMATS.join(", ")}`
    });
  }
  if (fsPage)
    return serveFsPageExport(deps, request.sessionId, request.relPath, format, query, res);
  let file: ReturnType<typeof resolveChatFileAcrossRoots>;
  try {
    file = resolveChatFileAcrossRoots(roots, request.sessionId, request.relPath);
  } catch {
    return sendJson(res, 404, { error: "Not a chat file path" });
  }
  // The ZIP unit is the artifact folder (the one promotion copies), else the page's folder.
  const unit = promotionUnit(file.ref);
  const unitDir = unit
    ? path.join(chatSessionRoot(file.projectRoot, request.sessionId), ...unit.split("/"))
    : path.dirname(file.abs);
  const hangUp = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) hangUp.abort();
  });
  try {
    const result =
      format === "zip" && isLoosePage(file.ref)
        ? zipLoosePage(
            file.abs,
            file.area === "library"
              ? chatProjectLibraryRoot(file.projectRoot)
              : chatSessionRoot(file.projectRoot, request.sessionId)
          )
        : await exportHtmlArtifact(
            file.abs,
            format,
            unitDir,
            { ...parseVideoExportQuery(query), signal: hangUp.signal },
            format === "pptx" ? readProjectExportTemplate(file.projectRoot) : undefined
          );
    if (hangUp.signal.aborted) return;
    if (!result.ok) return sendJson(res, result.status, { error: result.message });
    res.writeHead(200, {
      "Content-Type": result.mimeType,
      "Content-Length": result.body.length,
      "Content-Disposition": attachmentDisposition(result.filename),
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": ARTIFACT_INERT_CSP,
      ...(result.note ? { "X-Mokun-Export-Note": result.note } : {}),
      ...noteTextHeader(result.noteLine, resolveDisplayLocale(req?.headers[UI_LOCALE_HEADER]))
    });
    res.end(result.body);
  } catch (error) {
    if (hangUp.signal.aborted) return;
    sendJson(res, 500, { error: unknownErrorMessage(error) });
  }
}

/** The note's sentences for the caller's language, as an ASCII header. */
export function noteTextHeader(
  line: DisplayPhrase[] | undefined,
  locale: DisplayLocale
): Record<string, string> {
  if (!line?.length) return {};
  const text = renderStepPhrase(locale, line) ?? renderBasePhrase(line);
  return { "X-Mokun-Export-Note-Text": encodeURIComponent(text) };
}

/** Whether a request path names the soundtrack of a page. */
export function isSoundtrackPath(pathname: string): boolean {
  return pathname.endsWith(SOUNDTRACK_SUFFIX);
}

/** `bytes=a-b`, `bytes=a-` or `bytes=-n` against `size`; null when absent or not a single range. */
export function byteRange(
  header: string | undefined,
  size: number
): { start: number; end: number } | "unsatisfiable" | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? "");
  if (!match || (match[1] === "" && match[2] === "")) return null;
  const first = Number(match[1]);
  const last = Number(match[2]);
  const start = match[1] === "" ? Math.max(0, size - last) : first;
  const end = match[1] === "" || match[2] === "" ? size - 1 : Math.min(last, size - 1);
  return start > end || start >= size ? "unsatisfiable" : { start, end };
}

/**
 * `GET /api/artifacts/<sid>/<ref>.mokun-sound.wav` — the sound a motion page declares, for the
 * page's own `<audio>`: the page's scope decides which files are reachable, the answer is inline and
 * honours a single byte range (an audio element seeks by ranges), and it is never cached by the client.
 */
export async function serveArtifactSoundtrack(
  deps: Parameters<typeof artifactFileScopeFor>[0],
  pathname: string,
  range: string | undefined,
  res: ServerResponse
): Promise<void> {
  const request = parseArtifactRequestPath(pathname);
  const relPath = request?.relPath?.slice(0, -SOUNDTRACK_SUFFIX.length);
  if (!request || !relPath) return sendJson(res, 404, { error: "Not found" });
  let abs: string;
  try {
    abs = resolveArtifactFile(
      artifactFileScopeFor(deps, request.sessionId),
      request.sessionId,
      relPath
    );
  } catch {
    return sendJson(res, 404, { error: "Not a file of this chat" });
  }
  try {
    const result = await exportHtmlArtifact(abs, "wav", path.dirname(abs));
    if (!result.ok) return sendJson(res, result.status, { error: result.message });
    const size = result.body.length;
    const wanted = byteRange(range, size);
    const headers = {
      "Content-Type": result.mimeType,
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": ARTIFACT_INERT_CSP,
      "Access-Control-Allow-Origin": "*"
    };
    if (wanted === "unsatisfiable") {
      res.writeHead(416, { ...headers, "Content-Range": `bytes */${size}` });
      res.end();
    } else if (wanted) {
      res.writeHead(206, {
        ...headers,
        "Content-Length": wanted.end - wanted.start + 1,
        "Content-Range": `bytes ${wanted.start}-${wanted.end}/${size}`
      });
      res.end(result.body.subarray(wanted.start, wanted.end + 1));
    } else {
      res.writeHead(200, { ...headers, "Content-Length": size });
      res.end(result.body);
    }
  } catch (error) {
    sendJson(res, 500, { error: unknownErrorMessage(error) });
  }
}
