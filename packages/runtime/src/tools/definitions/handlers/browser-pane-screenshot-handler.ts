/** The `screenshot` action of the `browser` tool: capture, keep a durable copy, attach for vision. */

import path from "node:path";
import { noteSuppressedError, unknownErrorMessage } from "../../../utils/unknown-error.js";
import type { BrowserPaneCall } from "../../browser-pane/browser-pane-call.js";
import type { BrowserPaneHost } from "../../browser-pane/browser-pane-host.js";
import { saveToolScreenshot } from "../../browser-verify/verify-screenshots.js";
import { appendToolVisionMarker } from "../../tool-result-vision.js";
import { failure, type BrowserPaneToolDeps } from "./browser-pane-handler-shared.js";

/** Workspace-relative when the file is inside the workspace, else absolute. */
function reportedPath(workspaceRoot: string, file: string): string {
  const relative = path.relative(workspaceRoot, file);
  return relative.startsWith("..") || path.isAbsolute(relative) ? file : relative;
}

/** The chat's durable copy of a screenshot; the pruned original when none can be kept. */
async function keptScreenshot(
  deps: BrowserPaneToolDeps,
  sessionId: string,
  file: string
): Promise<string> {
  if (!deps.keepToolImage) return file;
  try {
    return await deps.keepToolImage(sessionId, file);
  } catch (error) {
    noteSuppressedError("browser-pane-screenshot-handler.keep-screenshot", error, "best-effort");
    return file;
  }
}

/**
 * The screenshot lands in the workspace's bounded screenshot directory; a chat
 * keeps a durable copy and reports that path, so the model can show it in its
 * answer after the folder is pruned. A model that can see images also gets it
 * attached.
 */
export async function screenshotResult(
  call: Extract<BrowserPaneCall, { action: "screenshot" }>,
  host: BrowserPaneHost,
  deps: BrowserPaneToolDeps
): Promise<string> {
  const { workspaceRoot } = deps;
  if (call.problem) return failure(call.action, call.problem);
  if (!workspaceRoot)
    return failure("screenshot", "The screenshot has no workspace to be saved in.");
  const { region, scale } = call;
  const shot =
    region || scale !== undefined
      ? await host.agent.screenshot({
          ...(region ? { region } : {}),
          ...(scale !== undefined ? { scale } : {})
        })
      : await host.agent.screenshot();
  const covered = shot.region ?? region;
  const state = host.state();
  const saved = await saveToolScreenshot(workspaceRoot, Buffer.from(shot.base64, "base64"));
  const sessionId = deps.sessionId?.trim();
  const file = sessionId ? await keptScreenshot(deps, sessionId, saved) : saved;
  const json = JSON.stringify({
    success: true,
    action: "screenshot",
    url: state?.url ?? "",
    title: state?.title ?? "",
    width: shot.width,
    height: shot.height,
    ...(covered
      ? {
          region: covered,
          css_px_per_image_px: Math.round((covered.width / shot.width) * 1000) / 1000
        }
      : {}),
    screenshot_path: reportedPath(workspaceRoot, file)
  });
  if (deps.visionAvailable === false || !sessionId || !deps.attachImageFromPath) return json;
  try {
    const attachment = await deps.attachImageFromPath(sessionId, file);
    const note = `\n[Browser screenshot attached for vision: ${attachment.width}x${attachment.height} — inspect it on the next turn.]`;
    return appendToolVisionMarker(`${json}${note}`, [attachment]);
  } catch (error) {
    return `${json}\n[Screenshot vision attach failed: ${unknownErrorMessage(error)}]`;
  }
}
