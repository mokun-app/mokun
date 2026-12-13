/**
 * The Design tab's project search: name or brief contains every word of the
 * query, case- and accent-folded (Swift `matching`).
 */

import type { ChatProjectSummary } from "../../application/session-store.js";
import { matchesQueryWords } from "../../domain/design-catalog.js";

export function matchingDesignProjects(
  projects: ChatProjectSummary[],
  query: string
): ChatProjectSummary[] {
  return projects.filter((project) =>
    matchesQueryWords(`${project.name} ${project.summary ?? ""}`, query)
  );
}
