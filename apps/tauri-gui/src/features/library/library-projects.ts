/**
 * The project chips of the all-projects Library page (pure): one chip per project that holds a
 * file, in the listing's order, counting that project's files whatever kind, type or search is
 * set. A selected project narrows the list and the kind counts to itself.
 */

import type { LibraryEntry, LibraryProject } from "./library-model.js";

export interface LibraryProjectChip {
  id: string;
  name: string;
  count: number;
}

/** What the page needs to filter by project: the selection and how a project looks. */
export interface LibraryProjectFilter {
  selected: string | null;
  onSelect: (projectId: string | null) => void;
  /** Icon and color ids of the chat projects (the sidebar's), by project id. */
  appearance: ReadonlyMap<string, { icon?: string | undefined; color?: string | undefined }>;
}

/**
 * The chips: projects with files, plus the selected one even at 0 (so it can be cleared). Empty
 * unless two projects have files or one is selected — one project alone has nothing to choose.
 */
export function libraryProjectChips(
  entries: readonly LibraryEntry[],
  projects: readonly LibraryProject[],
  selected: string | null
): LibraryProjectChip[] {
  const counts = new Map<string, number>();
  for (const entry of entries) counts.set(entry.projectId, (counts.get(entry.projectId) ?? 0) + 1);
  const chips = projects
    .filter((project) => (counts.get(project.id) ?? 0) > 0 || project.id === selected)
    .map((project) => ({ id: project.id, name: project.name, count: counts.get(project.id) ?? 0 }));
  const filled = chips.filter((chip) => chip.count > 0).length;
  return selected !== null || filled >= 2 ? chips : [];
}

/** The entries of one project; every entry when none is selected. */
export function libraryInProject(
  entries: readonly LibraryEntry[],
  projectId: string | null
): LibraryEntry[] {
  return projectId === null
    ? [...entries]
    : entries.filter((entry) => entry.projectId === projectId);
}
