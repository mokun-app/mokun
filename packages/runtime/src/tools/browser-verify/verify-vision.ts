/**
 * Attach a verify screenshot for the next vision turn (same marker plane as
 * workspace_read images).
 */

import type { ImageAttachment } from "../../image/types.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { appendToolVisionMarker } from "../tool-result-vision.js";

/** What the attach note says: the label of the `[… attached for vision: <path>]` line and what to do with the image. */
export interface VisionNoteWording {
  label: string;
  hint: string;
}

const VERIFY_SCREENSHOT_WORDING: VisionNoteWording = {
  label: "Verify screenshot attached for vision",
  hint: "inspect layout/UI directly on the next turn.\nDo not start a second browser session just to view this screenshot."
};

export async function appendBrowserVerifyVisionMarker(
  jsonText: string,
  absoluteScreenshotPaths: string | readonly string[],
  deps: {
    sessionId?: string;
    attachImageFromPath?: (sessionId: string, sourcePath: string) => Promise<ImageAttachment>;
  },
  wording: VisionNoteWording = VERIFY_SCREENSHOT_WORDING
): Promise<string> {
  const sessionId = deps.sessionId?.trim();
  if (!sessionId || !deps.attachImageFromPath) {
    return jsonText;
  }
  const attachments: ImageAttachment[] = [];
  for (const screenshotPath of [absoluteScreenshotPaths].flat()) {
    try {
      attachments.push(await deps.attachImageFromPath(sessionId, screenshotPath));
    } catch (error) {
      noteSuppressedError("verify-vision.attach", error, "best-effort");
    }
  }
  const first = attachments[0];
  if (!first) return jsonText;
  const note = [
    "",
    ...attachments.map((a) => `[${wording.label}: ${a.originalPath}]`),
    `${first.width}x${first.height} — ${wording.hint}`
  ].join("\n");
  return appendToolVisionMarker(`${jsonText}${note}`, attachments);
}
