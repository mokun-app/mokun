import { buildSkillsSection } from "../../prompts/sections/skills.js";
import { UNAVAILABLE } from "../types.js";
import { defineContextSource } from "../source.js";
import type { AmbientInputStore } from "../ambient-inputs.js";

export const MOKUN_SKILL_CATALOG_KEY = "mokun/skill-catalog";

export interface SkillCatalogEntry {
  /** Loadable id; absent only in baselines persisted before ids were listed. */
  id?: string;
  name: string;
  description: string;
}

export interface SkillCatalogSourceValue {
  entries: SkillCatalogEntry[];
}

function renderCatalog(value: SkillCatalogSourceValue): string {
  return buildSkillsSection(value.entries);
}

export function createSkillCatalogContextSource(store: AmbientInputStore) {
  return defineContextSource<SkillCatalogSourceValue>({
    key: MOKUN_SKILL_CATALOG_KEY,
    placement: "history",
    serialize: (value) => ({
      entries: value.entries.map((e) => ({
        ...(e.id !== undefined ? { id: e.id } : {}),
        name: e.name,
        description: e.description
      }))
    }),
    deserialize: (json) => json as SkillCatalogSourceValue,
    equal: (a, b) => JSON.stringify(a.entries) === JSON.stringify(b.entries),
    load: () => {
      const entries = store.get().skillCatalog;
      if (!entries || entries.length === 0) return UNAVAILABLE;
      return { entries };
    },
    renderBaseline: renderCatalog,
    renderUpdate: (_previous, current) =>
      `Available skills catalog updated — the current set follows and supersedes any earlier copy:\n\n${renderCatalog(current)}`
  });
}
