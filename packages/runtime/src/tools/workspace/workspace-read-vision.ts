import type { ImageAttachment } from "../../image/types.js";
import { validateSandbox } from "../workspace-write/guards.js";
import { appendToolVisionMarker, isWorkspaceVisionImagePath } from "../tool-result-vision.js";
import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";

export interface WorkspaceReadVisionDeps {
  workspaceRoot: string;
  readOnlyRoots?: string[];
  sessionId?: string;
  attachImageFromPath?: (sessionId: string, sourcePath: string) => Promise<ImageAttachment>;
}

/**
 * An image read for a turn that takes no image input: the text the document
 * plane read from the file (OCR, size, date), headed by what the model cannot
 * do — never a claim that pixels follow.
 */
export function unseenImageRead(logicalPath: string, extractedText: string | null): string {
  return [
    `[Image not visible: ${logicalPath}]`,
    "The model serving this chat takes no image input, so its pixels cannot reach you.",
    extractedText
      ? "Below is only the text read from the file. Tell the user you cannot see the picture itself; never describe it beyond that text."
      : "Tell the user you cannot see this image. Never describe or guess its content.",
    ...(extractedText ? ["", extractedText] : [])
  ].join("\n");
}

export async function tryWorkspaceReadVisionResult(
  logicalPath: string,
  physicalRelPath: string,
  deps: WorkspaceReadVisionDeps
): Promise<string | null> {
  if (!isWorkspaceVisionImagePath(logicalPath)) return null;
  const sessionId = deps.sessionId?.trim();
  if (!sessionId || !deps.attachImageFromPath) return null;

  let absolutePath: string;
  try {
    absolutePath = validateSandbox(deps.workspaceRoot, physicalRelPath, deps.readOnlyRoots ?? []);
  } catch (error) {
    noteSuppressedError("workspace-read-vision.tryWorkspaceReadVisionResult", error, "probe");
    return null;
  }

  try {
    const attachment = await deps.attachImageFromPath(sessionId, absolutePath);
    const text = [
      `[Image attached for vision: ${logicalPath}]`,
      `${attachment.width}x${attachment.height} ${attachment.mimeType}`,
      "The image is embedded in the next model turn."
    ].join("\n");
    return appendToolVisionMarker(text, [attachment]);
  } catch (err) {
    const reason = unknownErrorMessage(err);
    return `[Image vision attach failed for ${logicalPath}: ${reason}]`;
  }
}
