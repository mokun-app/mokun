import path from "node:path";

import { listStoredSessionFolders } from "./session-list-store.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { ProjectKnowledgeSource } from "../../project-knowledge/project-knowledge-types.js";

import { chatProjectSources } from "../../chat/chat-project-context.js";
import { readStoredChatProjectIndex } from "../../chat/chat-project-index.js";

/**
 * The folders the shared chat index must keep rows for: every chat project on
 * disk (its root, documents and read-only paths, whether or not this runtime
 * served it yet), every folder a stored chat is granted, and the live
 * sources. `null` when any part cannot be read — the index then prunes nothing,
 * because a partial answer would delete what it failed to list.
 */
export function retainedKnowledgeRoots(
  configDir: string,
  liveSources: readonly ProjectKnowledgeSource[]
): string[] | null {
  try {
    const index = readStoredChatProjectIndex(configDir);
    if (!index) return null;
    const roots = new Set<string>();
    for (const record of index.projects) {
      roots.add(record.rootPath);
      const sources = chatProjectSources(record.rootPath, configDir);
      for (const source of sources.knowledgeSources) roots.add(source.path);
      for (const root of sources.readOnlyRoots) roots.add(root);
    }
    for (const folder of listStoredSessionFolders()) roots.add(folder);
    for (const source of liveSources) roots.add(source.path);
    return [...roots].filter((root) => root.trim().length > 0).map((root) => path.resolve(root));
  } catch (error) {
    noteSuppressedError("knowledge-retained-roots", error, "best-effort");
    return null;
  }
}
