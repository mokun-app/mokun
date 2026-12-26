/**
 * The browser pane's user controls over IPC beyond navigation and input: stop,
 * handing the page to the user, find in page, zoom, address suggestions and the marked-area reference. Each
 * answers `{ success }` like the other `browserPane*` methods; the session
 * scoping and the host come from `browser-pane-ipc.ts` and the workbench processor.
 */

import { AttachmentAdmissionError } from "../../attachments/attachment-limits.js";
import type { BrowserPaneHost } from "../../tools/browser-pane/browser-pane-host.js";
import type { BrowserPaneFindDirection } from "../../tools/browser-pane/browser-pane-find-in-page.js";
import { asRecordOrEmpty } from "../../utils/unknown-record.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { attachmentWireResult } from "./attachment-processor.js";

const FIND_DIRECTIONS: readonly BrowserPaneFindDirection[] = ["next", "previous", "clear"];

function finite(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** "Selbst steuern" (`take`) and "Weiter" (`release`); idempotent, answers who drives afterwards. */
export function userDrive(host: BrowserPaneHost, params: unknown): unknown {
  const { action } = asRecordOrEmpty(params);
  if (action !== "take" && action !== "release") {
    return { success: false, error: "action must be take or release" };
  }
  if (action === "take") host.drive.take();
  else host.drive.release();
  return { success: true, userDriving: host.drive.driving };
}

export async function userStop(host: BrowserPaneHost): Promise<unknown> {
  const result = await host.tools.stop();
  return result.ok ? { success: true } : { success: false, error: result.error };
}

export async function userFindInPage(host: BrowserPaneHost, params: unknown): Promise<unknown> {
  const input = asRecordOrEmpty(params);
  const direction = FIND_DIRECTIONS.find((candidate) => candidate === input.direction);
  if (typeof input.query !== "string" || !direction) {
    return { success: false, count: 0, current: 0 };
  }
  return { success: true, ...(await host.tools.findInPage(input.query, direction)) };
}

export async function userZoom(host: BrowserPaneHost, params: unknown): Promise<unknown> {
  const level = finite(asRecordOrEmpty(params).level);
  if (level === undefined) return { success: false, error: "level is required" };
  const result = await host.tools.setZoom(level);
  return result.ok ? { success: true, zoom: result.zoom } : { success: false, error: result.error };
}

export function userSuggest(host: BrowserPaneHost, params: unknown): unknown {
  const query = asRecordOrEmpty(params).query;
  return { success: true, suggestions: host.tools.suggest(typeof query === "string" ? query : "") };
}

/**
 * The marked area (`browserPanePick` `region`): the Markdown reference is admitted
 * as a reference chip like an element pick, the cropped screenshot as an image
 * attachment of its own, answered as `image` next to the reference's result.
 */
export async function userPickArea(
  deps: Pick<IpcServerDeps, "attachments" | "store">,
  host: BrowserPaneHost,
  params: unknown
): Promise<unknown> {
  const input = asRecordOrEmpty(params);
  const [x, y, width, height] = [input.x, input.y, input.width, input.height].map(finite);
  if (x === undefined || y === undefined || width === undefined || height === undefined) {
    return { success: false, error: "x, y, width and height are required" };
  }
  const { attachments } = deps;
  if (!attachments)
    return { success: false, error: "Attachments are not available in this runtime." };
  const picked = await host.tools.pickArea({ x, y, width, height });
  if (!picked.ok) return { success: false, error: picked.error };
  const sessionId = deps.store.getState().sessionId;
  try {
    const reference = await attachments.admitReference({
      sessionId,
      label: picked.reference.label,
      markdown: picked.reference.markdown,
      reference: picked.reference.reference
    });
    const image = await attachments.admit({
      sessionId,
      data: picked.screenshot.base64,
      filename: `${picked.reference.label}.png`,
      origin: "inline"
    });
    return { ...attachmentWireResult(reference), image: attachmentWireResult(image) };
  } catch (error) {
    if (!(error instanceof AttachmentAdmissionError)) throw error;
    return { success: false, code: error.code, reason: error.message, error: error.message };
  }
}
