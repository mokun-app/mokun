/** What the imports of one onboarding brought along, summed for the "Brought along" row. */

import type { ImportApp } from "../../domain/import-preview.js";
import type { ImportKept } from "./use-import-flow.js";

export interface BroughtSummary {
  apps: ImportApp[];
  profile: boolean;
  memories: number;
  projects: number;
  chats: number;
  /** Chats a background pass is still reading. */
  learningChats: number;
}

export function mergeBrought(current: BroughtSummary | null, kept: ImportKept): BroughtSummary {
  const { counts } = kept.committed;
  const before = current ?? {
    apps: [],
    profile: false,
    memories: 0,
    projects: 0,
    chats: 0,
    learningChats: 0
  };
  return {
    apps: before.apps.includes(kept.app) ? before.apps : [...before.apps, kept.app],
    profile: before.profile || kept.profile,
    memories: before.memories + counts.memories,
    projects: before.projects + counts.projects,
    chats: before.chats + counts.chats,
    learningChats: before.learningChats + kept.learningChats
  };
}
