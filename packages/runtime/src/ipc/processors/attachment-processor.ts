import { AttachmentAdmissionError } from "../../attachments/attachment-limits.js";
import type { AttachmentSummary } from "../../attachments/attachment-types.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { IPC_ATTACHMENT_METHODS, type IpcActionResult, type IpcMethod } from "../protocol.js";

export interface AttachmentProcessorContext {
  deps: IpcServerDeps;
}

/**
 * One wire shape for every attach method. `id` + `filename` stay top-level
 * for clients that predate the unified `attachment` object.
 */
export function attachmentWireResult(summary: AttachmentSummary): {
  success: true;
  id: string;
  filename: string;
  attachment: AttachmentSummary;
} {
  return { success: true, id: summary.id, filename: summary.label, attachment: summary };
}

/** `attach` is kind-agnostic: the runtime classifies by content. */
export async function handleAttachmentAction(
  context: AttachmentProcessorContext,
  method: string,
  params: unknown
): Promise<IpcActionResult> {
  if (!IPC_ATTACHMENT_METHODS.has(method as IpcMethod)) return { handled: false };
  const { deps } = context;
  const attachments = deps.attachments;
  if (!attachments) throw new Error("Attachments are not available in this runtime");

  switch (method) {
    case "attach": {
      const { path, data, filename } = (params ?? {}) as {
        path?: unknown;
        data?: unknown;
        filename?: unknown;
      };
      try {
        const summary = await attachments.admit({
          sessionId: deps.store.getState().sessionId,
          ...(typeof path === "string" && path ? { path } : {}),
          ...(typeof data === "string" && data ? { data } : {}),
          ...(typeof filename === "string" && filename ? { filename } : {}),
          origin: typeof data === "string" && data ? "inline" : "path"
        });
        return { handled: true, result: attachmentWireResult(summary) };
      } catch (error) {
        if (!(error instanceof AttachmentAdmissionError)) throw error;
        return {
          handled: true,
          result: { success: false, code: error.code, reason: error.message, error: error.message }
        };
      }
    }

    case "detach": {
      const { id } = (params ?? {}) as { id?: unknown };
      if (typeof id !== "string" || !id) throw new Error(`${method} requires an id`);
      await attachments.detach(id);
      return { handled: true, result: { success: true } };
    }
  }

  return { handled: false };
}
