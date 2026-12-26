// ── The current user turn ──────────────────────────────────────────────────
// What builtin tools read from the latest user message: its text and the files
// attached to it.
import type { executeBuiltinTool } from "@mokun/runtime";
import type { SessionScope } from "./session-scope.js";

/** Paths attached to the CURRENT turn (the last user message); an earlier turn's attachment is never reused. */
export function latestUserAttachmentDeps(
  store: SessionScope["store"]
): Pick<
  Parameters<typeof executeBuiltinTool>[0],
  "getLatestAttachmentImagePath" | "getAttachmentDocumentPaths" | "getLatestAttachmentDocumentPath"
> {
  return {
    // Path of the image attached to the CURRENT turn (the last user message).
    // Restricted to that message so "transform this image" never grabs a stale
    // attachment from an earlier turn. Attachments carry image paths only.
    getLatestAttachmentImagePath: () => {
      const messages = store.getState().messages;
      for (let i = messages.length - 1; i >= 0; i--) {
        const message = messages[i];
        if (message?.role !== "user") continue;
        const paths = message.attachmentPaths;
        return paths && paths.length > 0 ? (paths[paths.length - 1] ?? null) : null;
      }
      return null;
    },
    getAttachmentDocumentPaths: () => {
      const messages = store.getState().messages;
      for (let i = messages.length - 1; i >= 0; i--) {
        const message = messages[i];
        if (message?.role !== "user") continue;
        return (
          message.documentAttachments
            ?.map((document) => document?.originalPath)
            .filter((value): value is string => Boolean(value)) ?? []
        );
      }
      return [];
    },
    getLatestAttachmentDocumentPath: () => {
      const messages = store.getState().messages;
      for (let i = messages.length - 1; i >= 0; i--) {
        const message = messages[i];
        if (message?.role !== "user") continue;
        const docs = message.documentAttachments;
        if (!docs?.length) return null;
        for (let j = docs.length - 1; j >= 0; j--) {
          const p = docs[j]?.originalPath;
          if (p) return p;
        }
        return null;
      }
      return null;
    }
  };
}

/** The text of the latest user message. */
export function latestUserMessage(store: SessionScope["store"]): string | undefined {
  const messages = store.getState().messages;
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message?.role === "user" && typeof message.text === "string") {
      return message.text;
    }
  }
  return undefined;
}
