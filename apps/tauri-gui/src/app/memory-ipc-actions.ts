/** The memory view's actions over the runtime's memory plane (`listMemories`, `getMemoryStats`). */

import type { RuntimePort } from "../application/project-port.js";
import { isRecord } from "../domain/is-record.js";
import { readMemoryEntry, type MemoryActions } from "../features/memory/MemoryView.js";
import {
  MEMORY_PAGE_SIZE,
  readMemoryByCategory,
  readMemoryObservability
} from "../features/memory/memory-model.js";
import { outcomeFailureMessage } from "../application/command-outcome.js";
import { uiText } from "../i18n/ui-text.js";
import { saveTextFile } from "../infrastructure/export/download-file.js";

/** Suggested name of the exported file when the runtime names no title; the save dialog lets the user change it. */
const MEMORY_EXPORT_FILENAME = "memory.md";

async function deleteMemory(chatStore: RuntimePort, id: string): Promise<boolean> {
  const outcome = await chatStore.executeRaw("deleteMemory", { id });
  return outcome.kind === "ok" && (!isRecord(outcome.result) || outcome.result.success !== false);
}

/** The memory plane's session counters (`getMemoryStats`), or null when the runtime has none. */
async function readMemoryStats(chatStore: RuntimePort) {
  const outcome = await chatStore.executeRaw("getMemoryStats", {});
  return outcome.kind === "ok" && isRecord(outcome.result)
    ? readMemoryObservability(outcome.result.observability)
    : null;
}

/** What the store holds for the project: all memories and per category (`getMemoryStats`). */
interface StoreCounts {
  total: number | null;
  byCategory: Record<string, number> | null;
}

async function readStoreCounts(chatStore: RuntimePort): Promise<StoreCounts> {
  const stats = await chatStore.executeRaw("getMemoryStats", {});
  if (stats.kind !== "ok" || !isRecord(stats.result)) return { total: null, byCategory: null };
  return {
    total: typeof stats.result.total === "number" ? stats.result.total : null,
    byCategory: readMemoryByCategory(stats.result.byCategory)
  };
}

export function memoryActionsFor(chatStore: RuntimePort): MemoryActions {
  // The counts do not depend on the search text: an unfiltered list (mount, refresh, reload after a
  // change) fetches them, a search keystroke reuses them until a save, delete or clear drops them.
  let counts: StoreCounts | undefined;
  return {
    list: async (search: string, limit: number = MEMORY_PAGE_SIZE) => {
      const needsStats = search.length === 0 || counts === undefined;
      const [outcome, fresh] = await Promise.all([
        chatStore.executeRaw(
          "listMemories",
          search.length > 0 ? { search, maxResults: limit } : { maxResults: limit }
        ),
        needsStats ? readStoreCounts(chatStore) : Promise.resolve(undefined)
      ]);
      if (
        outcome.kind !== "ok" ||
        !isRecord(outcome.result) ||
        !Array.isArray(outcome.result.memories)
      ) {
        throw new Error(outcomeFailureMessage(outcome, uiText("app.errors.loadMemories")));
      }
      const memories = outcome.result.memories
        .map((entry) => readMemoryEntry(entry))
        .filter((entry) => entry !== null);
      if (fresh !== undefined) counts = fresh;
      return {
        memories,
        // `listMemories.total` counts the rows it returned, which the limit cuts short.
        total: counts?.total ?? memories.length,
        byCategory: counts?.byCategory ?? null
      };
    },
    save: async (id: string, fields: { topic: string; content: string; tags: string[] }) => {
      const outcome = await chatStore.executeRaw("updateMemory", { id, ...fields });
      counts = undefined;
      return (
        outcome.kind === "ok" && (!isRecord(outcome.result) || outcome.result.success !== false)
      );
    },
    add: async (fields) => {
      const outcome = await chatStore.executeRaw("createMemory", { ...fields });
      counts = undefined;
      return (
        outcome.kind === "ok" && (!isRecord(outcome.result) || outcome.result.success !== false)
      );
    },
    remove: async (id: string) => {
      counts = undefined;
      return deleteMemory(chatStore, id);
    },
    exportMarkdown: async () => {
      const outcome = await chatStore.executeRaw("exportMemories", {});
      if (
        outcome.kind !== "ok" ||
        !isRecord(outcome.result) ||
        typeof outcome.result.markdown !== "string"
      ) {
        return false;
      }
      const title = typeof outcome.result.title === "string" ? outcome.result.title : "";
      const saved = await saveTextFile({
        filename: title ? `${title}.md` : MEMORY_EXPORT_FILENAME,
        content: outcome.result.markdown,
        mimeType: "text/markdown"
      });
      return saved !== "unavailable";
    },
    stats: () => readMemoryStats(chatStore),
    clearAll: async () => {
      const outcome = await chatStore.executeRaw("clearMemories", {});
      counts = undefined;
      if (outcome.kind !== "ok") throw new Error(outcome.message);
      if (isRecord(outcome.result) && outcome.result.success === false) {
        throw new Error(
          typeof outcome.result.error === "string"
            ? outcome.result.error
            : uiText("app.errors.clear")
        );
      }
      const cleared =
        isRecord(outcome.result) && typeof outcome.result.count === "number"
          ? outcome.result.count
          : 0;
      return { cleared };
    }
  };
}
