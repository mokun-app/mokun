/** Session methods on the chat's working folder: choosing it, indexing and transcribing it. */

import { setSessionApprovalMode } from "../../agent/session/session-approval-mode.js";
import { DEFAULT_APPROVAL_MODE } from "../../permissions/approval-mode.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import type { SessionProcessorContext } from "./session-processor-types.js";

export function handleSetChatWorkingFolder(
  context: SessionProcessorContext,
  params: unknown
): unknown {
  const { deps } = context;
  if (!deps.setChatWorkingFolder) {
    throw new Error("setChatWorkingFolder not available");
  }
  const { path } = (params ?? {}) as { path?: string | null };
  const result = deps.setChatWorkingFolder(path ?? null);
  // Without a folder the chat writes only its own deliverables and clients hide the
  // approval-mode chip, so the mode returns to the default instead of acting unseen.
  if (result.success && !deps.getWorkingFolder?.() && deps.store) {
    setSessionApprovalMode(deps.store, DEFAULT_APPROVAL_MODE);
  }
  context.broadcastState?.();
  return result;
}

export function handleSetFolderIndexPaused(
  context: SessionProcessorContext,
  params: unknown
): unknown {
  const { deps } = context;
  if (!deps.setFolderIndexPaused) {
    throw new Error("setFolderIndexPaused not available");
  }
  const { paused } = (params ?? {}) as { paused?: boolean };
  const result = deps.setFolderIndexPaused(paused === true);
  context.broadcastState?.();
  return result;
}

export async function handleGetFolderIndexPlan(
  { deps }: SessionProcessorContext,
  params: unknown
): Promise<unknown> {
  if (!deps.getFolderIndexPlan) throw new Error("getFolderIndexPlan not available");
  const { path } = (params ?? {}) as { path?: string };
  if (typeof path !== "string" || path.trim() === "") return { error: "path is required" };
  try {
    return await deps.getFolderIndexPlan(path);
  } catch (error) {
    return { error: unknownErrorMessage(error) };
  }
}

export async function handleGetFolderTranscriptionPlan({
  deps
}: SessionProcessorContext): Promise<unknown> {
  const plan = (await deps.getFolderTranscriptionPlan?.()) ?? null;
  return { success: true, plan };
}

export async function handleSetFolderTranscription(
  context: SessionProcessorContext,
  params: unknown
): Promise<unknown> {
  const { deps } = context;
  if (!deps.setFolderTranscription) {
    throw new Error("setFolderTranscription not available");
  }
  const { enabled } = (params ?? {}) as { enabled?: boolean };
  const result = await deps.setFolderTranscription(enabled === true);
  context.broadcastState?.();
  return result;
}
