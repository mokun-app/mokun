/**
 * `GET /api/browser-pane/frame?sessionId=&afterSeq=&waitMs=` — the browser
 * pane's frame long poll (session-scoped like the workbench actions). It
 * answers as soon as a frame newer than `afterSeq` exists, or after `waitMs`
 * (≤ 5 s) without one; an `afterSeq` ahead of the pane's sequence (a cursor
 * from before a runtime restart) reads from the start. Polling is what keeps
 * the pane watched: clients re-ask within `BROWSER_PANE_WATCH_GRACE_MS` of an
 * answer, and stop asking to hide it. Frames travel as raw bytes, never
 * base64 in JSON.
 *
 * Body (`application/vnd.mokun.browser-frame`):
 *   UInt32 big-endian N · N bytes UTF-8 JSON head · image bytes
 * head = `{ frame: { seq, mime, width, height, url, title } | null, state }`
 * where width/height are CSS px (the input space) and the image follows only
 * when `frame` is set. `state` is the pane state, null when no page is open.
 */

import type { ServerResponse } from "node:http";
import type {
  BrowserPaneFrame,
  BrowserPaneState
} from "../tools/browser-pane/browser-pane-types.js";
import type { BrowserPaneHost } from "../tools/browser-pane/browser-pane-host.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { errorTextFor } from "./companion-error-text.js";
import { resolveActionDeps } from "./action-deps.js";
import { browserPaneClientState } from "./browser-pane-client-state.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";

export const BROWSER_PANE_FRAME_PATH = "/api/browser-pane/frame";
export const BROWSER_PANE_FRAME_CONTENT_TYPE = "application/vnd.mokun.browser-frame";

type Query = Record<string, string | string[] | undefined>;

function queryString(query: Query, key: string): string | undefined {
  const value = query[key];
  return Array.isArray(value) ? value[0] : value;
}

function queryNumber(query: Query, key: string): number {
  const parsed = Number(queryString(query, key));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function encodeBrowserPaneFrameResponse(
  frame: BrowserPaneFrame | null,
  state: BrowserPaneState | null
): Buffer {
  const head = Buffer.from(
    JSON.stringify({
      frame: frame
        ? {
            seq: frame.seq,
            mime: frame.mime,
            width: frame.width,
            height: frame.height,
            url: frame.url,
            title: frame.title
          }
        : null,
      state
    }),
    "utf8"
  );
  const length = Buffer.alloc(4);
  length.writeUInt32BE(head.length, 0);
  return Buffer.concat(frame ? [length, head, frame.image] : [length, head]);
}

function sendJsonError(res: ServerResponse, status: number, error: string): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: errorTextFor(res, error) }));
}

export async function serveBrowserPaneFrame(
  deps: IpcServerDeps,
  query: Query,
  res: ServerResponse
): Promise<void> {
  let host: BrowserPaneHost | undefined;
  let scoped = deps;
  try {
    scoped = resolveActionDeps(deps, queryString(query, "sessionId"));
    host = scoped.getBrowserPane?.();
  } catch (error) {
    sendJsonError(res, 404, unknownErrorMessage(error));
    return;
  }
  if (!host) {
    sendJsonError(res, 404, "The browser is not available in this session.");
    return;
  }
  // The caller gave up (pane hidden, app quit): stop waiting for its frame.
  const abandoned = new AbortController();
  res.on("close", () => abandoned.abort());
  try {
    const frame = await host.nextFrame(queryNumber(query, "afterSeq"), {
      waitMs: queryNumber(query, "waitMs"),
      signal: abandoned.signal
    });
    if (abandoned.signal.aborted) return;
    const body = encodeBrowserPaneFrameResponse(frame, browserPaneClientState(scoped, host));
    res.writeHead(200, {
      "Content-Type": BROWSER_PANE_FRAME_CONTENT_TYPE,
      "Content-Length": body.length,
      "Cache-Control": "no-store"
    });
    res.end(body);
  } catch (error) {
    if (!res.headersSent) sendJsonError(res, 500, unknownErrorMessage(error));
  }
}
