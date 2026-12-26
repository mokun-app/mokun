import { createWriteStream } from "node:fs";
import { mkdir, open, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import type { ChatDeliverableScope } from "../../../workspace/chat-session-layout.js";
import { resolveValidatedWriteTarget } from "../../artifact/write-target.js";
import {
  checkpointSubjectPath,
  displayGrantedPath,
  type WorkspaceGrant
} from "../../sandbox-roots.js";
import { safeFetch, validateFetchUrl } from "../../web/web-search.js";
import { pickStringArg } from "../../../utils/tool-arg-utils.js";
import { MAX_DOWNLOAD_BYTES } from "../../web/web-tool-handlers-types.js";
import { failOpenBounds, isTimeoutError } from "../../../utils/deadline.js";
import { opClass, startLearnedDeadline } from "../../../utils/learned-deadline.js";
import { noteSuppressedError, unknownErrorMessage } from "../../../utils/unknown-error.js";
import { currentHopAdmission, toolCallTimeoutSignal } from "../../../utils/tool-call-context.js";

import { truncate } from "../../../utils/text-utils.js";
/**
 * Prior and floor of the learned `fetch:download` deadline. It covers the whole
 * transfer, so completed samples vary with file size; the floor keeps that from
 * shortening it, and only a slow link (timeouts, then long transfers) grows it.
 * @provenance prior
 */
const DOWNLOAD_PRIOR_MS = 45_000;

export interface DownloadFileDeps {
  checkpointManager?: { recordBeforeWrite(filePath: string): void };
  grants?: readonly WorkspaceGrant[] | undefined;
  /** Set on chat sessions; the code surface leaves it unset. */
  deliverableScope?: ChatDeliverableScope | null | undefined;
}

/** Writes the response body to `absPath`; a body without Content-Length is capped while it streams. */
async function writeResponseBody(response: Response, absPath: string): Promise<void> {
  if (!response.body) {
    await writeFile(absPath, Buffer.from(await response.arrayBuffer()));
    return;
  }
  let received = 0;
  const sizeGuard = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      received += chunk.length;
      if (received > MAX_DOWNLOAD_BYTES) {
        callback(new Error(`download exceeded the ${MAX_DOWNLOAD_BYTES / 1024 / 1024} MB limit`));
        return;
      }
      callback(null, chunk);
    }
  });
  try {
    await pipeline(
      Readable.fromWeb(response.body as WebReadableStream<Uint8Array>),
      sizeGuard,
      createWriteStream(absPath)
    );
  } catch (error) {
    await rm(absPath, { force: true }).catch((error: unknown) => {
      noteSuppressedError("web-download-handler.writeResponseBody", error, "best-effort");
    });
    throw error;
  }
}

const HTML_DESTINATION = /\.(?:html?|xhtml)$/i;
const HTML_DOCUMENT_START = /^\s*(?:<!doctype\s+html|<html[\s>]|<head[\s>]|<body[\s>])/i;
/** Bytes read from the start of a download to recognise an HTML page. */
const SNIFF_BYTES = 512; // @provenance design

async function startsWithHtmlDocument(filePath: string): Promise<boolean> {
  const handle = await open(filePath, "r");
  try {
    const buffer = Buffer.alloc(SNIFF_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, SNIFF_BYTES, 0);
    return HTML_DOCUMENT_START.test(buffer.subarray(0, bytesRead).toString("utf8"));
  } finally {
    await handle.close();
  }
}

/** The file name of the URL; chat keeps downloads in its reserved folders, a repo gets the plain name. */
function defaultDownloadPath(url: string, deps: DownloadFileDeps): string {
  let basename = "download.bin";
  try {
    const parsed = new URL(url);
    const last = path.posix.basename(parsed.pathname);
    if (last && last !== "/" && last !== ".") basename = last.split("?")[0] || basename;
  } catch (error) {
    // keep default
    noteSuppressedError("web-download-handler.handleDownloadFile", error, "probe");
  }
  const looksImage = /\.(?:png|jpe?g|gif|webp|svg|avif)$/i.test(basename);
  return !deps.deliverableScope
    ? basename
    : looksImage
      ? `artifacts/assets/${basename}`
      : `uploads/${basename}`;
}

/** Check the response, write it beside the target and move it into place. */
async function saveDownload(
  response: Response,
  url: string,
  absPath: string,
  relPhysical: string,
  learned: ReturnType<typeof startLearnedDeadline>
): Promise<string> {
  const httpStatus = response.status;

  if (httpStatus >= 400) {
    return JSON.stringify({
      success: false,
      error: `HTTP ${httpStatus} — server rejected the request. Try a different URL or check if the asset requires authentication.`,
      http_status: httpStatus,
      url
    });
  }

  const declaredBytes = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(declaredBytes) && declaredBytes > MAX_DOWNLOAD_BYTES) {
    await response.body?.cancel().catch((error: unknown) => {
      noteSuppressedError("web-download-handler.handleDownloadFile", error, "probe");
    });
    return JSON.stringify({
      success: false,
      error: `File is ${Math.round(declaredBytes / 1024 / 1024)} MB — larger than the ${MAX_DOWNLOAD_BYTES / 1024 / 1024} MB download limit.`,
      url
    });
  }

  // Land the body beside the target so a refused page never replaces an existing file.
  const partPath = `${absPath}.${process.pid}.part`;
  await writeResponseBody(response, partPath);
  learned.settle("ok");

  // A 200 that serves an HTML page for a non-HTML destination is a login or error page.
  if (!HTML_DESTINATION.test(absPath) && (await startsWithHtmlDocument(partPath))) {
    await rm(partPath, { force: true });
    return JSON.stringify({
      success: false,
      error: `The server answered with an HTML page, not the file for ${path.basename(absPath)} — likely an error, login or consent page. Nothing was written; try a different URL.`,
      content_type: response.headers.get("content-type") ?? undefined,
      http_status: httpStatus,
      url
    });
  }
  await rename(partPath, absPath);
  const fileStats = await stat(absPath);

  const destRel = relPhysical;
  return JSON.stringify({
    success: true,
    path: destRel,
    writtenPaths: [destRel],
    size_bytes: fileStats.size,
    http_status: httpStatus,
    url
  });
}

export async function handleDownloadFile(
  workspaceRoot: string,
  args: Record<string, unknown>,
  deps: DownloadFileDeps = {}
): Promise<string> {
  const url = typeof args.url === "string" ? args.url.trim() : "";
  let destPath = pickStringArg(args, ["path"]) ?? "";
  if (!url) {
    return JSON.stringify({
      success: false,
      retryable: true,
      error: "download_file requires `url` — pass the direct file URL to download."
    });
  }
  if (!destPath) destPath = defaultDownloadPath(url, deps);

  const urlValidation = validateFetchUrl(url);
  if (!urlValidation.ok) {
    return JSON.stringify({ success: false, error: urlValidation.reason, url });
  }

  // The shell can leave a link at the destination or in front of it; the write
  // below runs on the host, so the guard decides on the resolved object.
  let absPath: string;
  try {
    absPath = resolveValidatedWriteTarget(
      destPath,
      { workspaceRoot, grants: deps.grants, deliverableScope: deps.deliverableScope },
      "entry"
    ).absPath;
  } catch (error) {
    return JSON.stringify({
      success: false,
      retryable: true,
      error: `download_file: \`path\` escapes the workspace root (${unknownErrorMessage(error)}) — use a workspace-relative path.`
    });
  }
  const grantCtx = { workspaceRoot, grants: deps.grants };
  const relPhysical = displayGrantedPath(absPath, grantCtx);

  // Downloads overwrite silently; snapshot first so /rewind can undo it.
  deps.checkpointManager?.recordBeforeWrite(checkpointSubjectPath(absPath, workspaceRoot));

  await mkdir(path.dirname(absPath), { recursive: true });

  const learned = startLearnedDeadline({
    key: opClass("fetch", "download"),
    ...failOpenBounds(DOWNLOAD_PRIOR_MS)
  });
  try {
    // safeFetch re-validates every redirect hop, so a public URL cannot
    // 302 its way to a private IP or cloud metadata endpoint.
    const { response } = await safeFetch(
      url,
      {
        headers: { "User-Agent": "Mokun/1.0 (Agent File Downloader)" },
        signal: toolCallTimeoutSignal(learned.deadline.ms)
      },
      currentHopAdmission()
    );

    return await saveDownload(response, url, absPath, relPhysical, learned);
  } catch (e) {
    learned.settle(isTimeoutError(e) ? "timeout" : "error");
    // Return a soft error (not a throw) so it doesn't trigger the consecutive-failure abort.
    const msg = truncate(unknownErrorMessage(e), 300, "");
    return JSON.stringify({
      success: false,
      error: `Download failed: ${msg}. Try a different URL or use shell_exec with: curl -L -o <path> <url>`,
      url
    });
  }
}
