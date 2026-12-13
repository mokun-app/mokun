/**
 * What the overview and the Sources / Memories sections state about the project beyond its record: the
 * document index, how many memories it holds and whether it remembers on its own. Read through the
 * project's own port, again when the record or the tab changes.
 */

import { useEffect, useState } from "react";
import type { KnowledgeIndexStatus } from "../domain/knowledge-index-presentation.js";
import type { ProjectPanes } from "./use-project-panes.js";

export interface ProjectHomeFacts {
  indexStatus: KnowledgeIndexStatus | null;
  memoryCount: number | null;
  autoMemoryOff: boolean;
}

export function useProjectHomeFacts(
  panes: Pick<ProjectPanes, "loadKnowledgeStatus" | "settings" | "actions">,
  refreshKey: unknown,
  /** False: nothing is asked (a sleeping workspace has no runtime to ask). */
  enabled = true
): ProjectHomeFacts {
  const [indexStatus, setIndexStatus] = useState<KnowledgeIndexStatus | null>(null);
  const [memoryCount, setMemoryCount] = useState<number | null>(null);
  const [autoMemoryOff, setAutoMemoryOff] = useState(false);
  const { loadKnowledgeStatus, settings } = panes;
  const listMemories = panes.actions.memoryActions.list;
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void loadKnowledgeStatus()
      .then((status) => !cancelled && setIndexStatus(status))
      .catch(() => {});
    void listMemories("")
      .then((loaded) => !cancelled && setMemoryCount(loaded.total))
      .catch(() => {});
    void settings
      .load()
      .then((record) => !cancelled && setAutoMemoryOff(record?.autoMemoryEnabled === false))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [loadKnowledgeStatus, listMemories, settings, refreshKey, enabled]);
  return { indexStatus, memoryCount, autoMemoryOff };
}
