/**
 * What the Canvas and the editor show of a file that is no page and no plain text, read by the
 * runtime for the focused chat: pages, tables, notebooks, a recording's transcript.
 */

import { useMemo, type MutableRefObject } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { readMediaTranscriptResult } from "../domain/media-transcript.js";
import { readNotebookPreviewResult } from "../domain/notebook-preview.js";
import { readOfficePreview } from "../domain/office-preview.js";
import { readTablePreviewResult } from "../domain/table-preview.js";
import type { CanvasReaders } from "../features/chat/CanvasFileBody.js";

export function useCanvasReaders(
  chatStore: ChatStore,
  focusedSession: MutableRefObject<string | null | undefined>
): CanvasReaders {
  return useMemo(() => {
    async function read<T>(
      method: string,
      params: { path: string; images?: number[] },
      view: (result: unknown) => T
    ): Promise<T | { kind: "error"; message: string }> {
      const sessionId = focusedSession.current;
      const outcome = await chatStore.executeRaw(method, {
        ...params,
        ...(sessionId ? { sessionId } : {})
      });
      return outcome.kind === "ok"
        ? view(outcome.result)
        : { kind: "error", message: outcome.message };
    }
    return {
      pages: (path, images = [1, 2, 3]) =>
        read("renderDocumentPreview", { path, images: [...images] }, readOfficePreview),
      table: (path) => read("readTablePreview", { path }, readTablePreviewResult),
      notebook: (path) => read("readNotebookPreview", { path }, readNotebookPreviewResult),
      // Cache only: nothing is transcribed by looking.
      transcript: (path) => read("readMediaTranscript", { path }, readMediaTranscriptResult)
    };
  }, [chatStore, focusedSession]);
}
