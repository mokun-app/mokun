/** The memory view's actions over the runtime's memory plane (`listMemories`, `getMemoryStats`). */

import type { RuntimePort } from "../application/project-port.js";
import { isRecord } from "../domain/is-record.js";
import { readMemoryEntry, type MemoryActions } from "../features/memory/MemoryView.js";
import { readMemoryByCategory, readMemoryObservability } from "../features/memory/memory-model.js";
import { outcomeFailureMessage } from "../application/command-outcome.js";
import { uiText } from "../i18n/ui-text.js";
import { saveTextFile } from "../infrastructure/export/download-file.js";

/** Suggested name of the exported file when the runtime names no title; the save dialog lets the user change it. */
const MEMORY_EXPORT_FILENAME = "memory.md";

async function deleteMemory(chatStore: RuntimePort, id: string): Promise<boolean> {
  const outcome = await chatStore.executeRaw("deleteMemory", { id });
  return outcome.kind === "ok" && (!isRecord(outcome.result) || outcome.result.success !== false);
}

/** Rows one list call loads, as on the Mac. @provenance contract */
const MEMORY_LIST_LIMIT = 200;

/** The memory plane's session counters (`getMemoryStats`), or null when the runtime has none. */
async function readMemoryStats(chatStore: RuntimePort) {
  const outcome = await chatStore.executeRaw("getMemoryStats", {});
  return outcome.kind === "ok" && isRecord(outcome.result)
    ? readMemoryObservability(outcome.result.observability)
    : null;
}

/** The store-wide per-category counts (`getMemoryStats.byCategory`), or null without them. */
async function readStoreCategories(chatStore: RuntimePort): Promise<Record<string, number> | null> {
  const stats = await chatStore.executeRaw("getMemoryStats", {});
  return stats.kind === "ok" && isRecord(stats.result)
    ? readMemoryByCategory(stats.result.byCategory)
    : null;
}

export function memoryActionsFor(chatStore: RuntimePort): MemoryActions {
  // The counts do not depend on the search text: an unfiltered list (mount, refresh, reload after a
  // change) fetches them, a search keystroke reuses them until a save, delete or clear drops them.
  let categories: Record<string, number> | null | undefined;
  return {
    list: async (search: string) => {
      const needsStats = search.length === 0 || categories === undefined;
      const [outcome, fresh] = await Promise.all([
        chatStore.executeRaw(
          "listMemories",
          search.length > 0
            ? { search, maxResults: MEMORY_LIST_LIMIT }
            : { maxResults: MEMORY_LIST_LIMIT }
        ),
        needsStats ? readStoreCategories(chatStore) : Promise.resolve(undefined)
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
      const total =
        typeof outcome.result.total === "number" ? outcome.result.total : memories.length;
      if (fresh !== undefined) categories = fresh;
      const byCategory = categories ?? null;
      return { memories, total, byCategory };
    },
    save: async (id: string, fields: { topic: string; content: string; tags: string[] }) => {
      const outcome = await chatStore.executeRaw("updateMemory", { id, ...fields });
      categories = undefined;
      return (
        outcome.kind === "ok" && (!isRecord(outcome.result) || outcome.result.success !== false)
      );
    },
    add: async (fields) => {
      const outcome = await chatStore.executeRaw("createMemory", { ...fields });
      categories = undefined;
      return (
        outcome.kind === "ok" && (!isRecord(outcome.result) || outcome.result.success !== false)
      );
    },
    remove: async (id: string) => {
      categories = undefined;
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
      categories = undefined;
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
