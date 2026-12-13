/**
 * The order of the Chat tab's projects (`reorderChatProjects`). The runtime
 * lists projects pinned first, then in the user's order inside each group; a
 * project moves only among its own group. Pure: these build the id list a
 * move sends and the optimistic list shown meanwhile; the runtime decides.
 */

import { isSharedChatProject } from "./session-move.js";
import type { ChatProjectSummary } from "./session-store.js";

export type InsertEdge = "before" | "after";

/** The projects the tree lists (and so can place): never a design or the shared space. */
export function orderableProjects(projects: readonly ChatProjectSummary[]): ChatProjectSummary[] {
  return projects.filter((project) => !project.design && !isSharedChatProject(project));
}

function sameGroup(left: ChatProjectSummary, right: ChatProjectSummary): boolean {
  return (left.pinned === true) === (right.pinned === true);
}

/**
 * Every tree project's id with `movedId` placed `edge` of `anchorId`. Null when
 * either is unknown, they sit in different groups, or nothing would change.
 */
export function reorderedIds(
  projects: readonly ChatProjectSummary[],
  movedId: string,
  anchorId: string,
  edge: InsertEdge
): string[] | null {
  const list = orderableProjects(projects);
  const moved = list.find((project) => project.id === movedId);
  const anchor = list.find((project) => project.id === anchorId);
  if (!moved || !anchor || moved === anchor || !sameGroup(moved, anchor)) return null;
  const rest = list.filter((project) => project !== moved).map((project) => project.id);
  const at = rest.indexOf(anchorId) + (edge === "after" ? 1 : 0);
  const next = [...rest.slice(0, at), movedId, ...rest.slice(at)];
  return next.every((id, index) => id === list[index]?.id) ? null : next;
}

/**
 * The edge a drop on `anchorId` takes and the ids it stores: the side asked for, or the other one when the
 * asked side is where the project already sits (a neighbour's near half), so a drop on any other row moves it.
 */
export function droppedOrder(
  projects: readonly ChatProjectSummary[],
  movedId: string,
  anchorId: string,
  edge: InsertEdge
): { edge: InsertEdge; ids: string[] } | null {
  const asked = reorderedIds(projects, movedId, anchorId, edge);
  if (asked) return { edge, ids: asked };
  const other: InsertEdge = edge === "before" ? "after" : "before";
  const ids = reorderedIds(projects, movedId, anchorId, other);
  return ids ? { edge: other, ids } : null;
}

/** One step up (-1) or down (1) inside the project's group; null at the end of it. */
export function steppedIds(
  projects: readonly ChatProjectSummary[],
  id: string,
  step: -1 | 1
): string[] | null {
  const list = orderableProjects(projects);
  const index = list.findIndex((project) => project.id === id);
  const neighbour = list[index + step];
  if (index < 0 || !neighbour) return null;
  return reorderedIds(projects, id, neighbour.id, step < 0 ? "before" : "after");
}

/** `projects` with the tree's projects in `ids` order first, the rest after in their order. */
export function withProjectOrder(
  projects: readonly ChatProjectSummary[],
  ids: readonly string[]
): ChatProjectSummary[] {
  const placed = new Set(ids);
  const byId = new Map(projects.map((project) => [project.id, project]));
  const first = ids.flatMap((id) => {
    const project = byId.get(id);
    return project ? [project] : [];
  });
  return [...first, ...projects.filter((project) => !placed.has(project.id))];
}
