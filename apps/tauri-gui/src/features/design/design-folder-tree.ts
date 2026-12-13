/**
 * The Design sidebar's rows before layout: folders (pinned, then most recent)
 * with their designs, then the loose designs; the roll-up of a design's chats
 * into one status mark; and what a move changes. Pure — the runtime owns
 * folders and membership (`design.folderId`), this only arranges them.
 */

import type { SessionRowStatus } from "../../application/session-activity.js";
import type { ChatProjectSummary } from "../../application/session-store.js";
import type { DesignPackView } from "../../domain/design-catalog.js";
import type { DesignFolderView } from "../../domain/design-folder.js";
import { uiText } from "../../i18n/ui-text.js";
import { sortDesignProjects } from "./DesignProjectsView.js";

export interface DesignTreeFolder {
  folder: DesignFolderView;
  designs: ChatProjectSummary[];
}

export interface DesignSidebarModel {
  folders: DesignTreeFolder[];
  loose: ChatProjectSummary[];
  designCount: number;
}

/**
 * A design naming a folder the list does not carry (deleted elsewhere, an
 * older runtime) is loose rather than lost.
 */
export function buildDesignSidebarModel(
  folders: readonly DesignFolderView[],
  designs: readonly ChatProjectSummary[]
): DesignSidebarModel {
  const known = new Set(folders.map((folder) => folder.id));
  const sorted = sortDesignProjects(
    designs.filter((project) => project.design !== undefined),
    "viewed"
  );
  const ordered = [...folders].sort(
    (a, b) => Number(b.pinned === true) - Number(a.pinned === true) || b.updatedAt - a.updatedAt
  );
  const tree = ordered.map((folder) => ({
    folder,
    designs: sorted.filter((project) => project.design?.folderId === folder.id)
  }));
  const loose = sorted.filter((project) => !known.has(project.design?.folderId ?? ""));
  return {
    folders: tree,
    loose,
    designCount: loose.length + tree.reduce((sum, entry) => sum + entry.designs.length, 0)
  };
}

/** The folder a design sits in, null for a loose one (or none open). */
export function folderIdContaining(
  model: DesignSidebarModel,
  designId: string | null
): string | null {
  if (!designId) return null;
  return (
    model.folders.find((entry) => entry.designs.some((d) => d.id === designId))?.folder.id ?? null
  );
}

const STATUS_RANK: Readonly<Record<SessionRowStatus, number>> = {
  needsApproval: 4,
  needsInput: 3,
  error: 2,
  running: 1
};

/** One mark for a design from its chats: what needs the user outranks a failure, which outranks a run. */
export function rolledUpStatus(
  statuses: ReadonlyArray<SessionRowStatus | null>
): SessionRowStatus | null {
  let best: SessionRowStatus | null = null;
  for (const status of statuses) {
    if (status && (best === null || STATUS_RANK[status] > STATUS_RANK[best])) best = status;
  }
  return best;
}

/** What "Move to…" offers for a design: the folders, then "no project"; the current one is marked. */
export interface MoveTarget {
  /** The folder's id; null = no project (loose). */
  folderId: string | null;
  name: string | null;
  current: boolean;
}

export function moveTargets(model: DesignSidebarModel, designId: string): MoveTarget[] {
  const current = folderIdContaining(model, designId);
  return [
    ...model.folders.map((entry) => ({
      folderId: entry.folder.id,
      name: entry.folder.name,
      current: entry.folder.id === current
    })),
    { folderId: null, name: null, current: current === null }
  ];
}

/** Moving a design onto the folder it is in changes nothing: no request. */
export function isMoveNoop(
  model: DesignSidebarModel,
  designId: string,
  folderId: string | null
): boolean {
  return folderIdContaining(model, designId) === folderId;
}

/** The output type as the sidebar names it: the pack's title, else the id spelled out (the pack loads with the runtime). */
export function designTypeCaption(project: ChatProjectSummary, pack: DesignPackView): string {
  const id = project.design?.outputType;
  if (!id) return "";
  const title = pack.outputTypes.find((type) => type.id === id)?.title;
  if (title) return title;
  const spelled = id.replace(/[_-]+/gu, " ");
  return spelled.charAt(0).toLocaleUpperCase() + spelled.slice(1);
}

/** The Phosphor icon of a design's output type, for a cover that has not loaded. */
export function designTypeIcon(project: ChatProjectSummary, pack: DesignPackView): string {
  return pack.outputTypes.find((type) => type.id === project.design?.outputType)?.icon ?? "palette";
}

/** What the sidebar's switcher card says: the open design and its folder, else how much there is. */
export interface DesignSidebarHeader {
  title: string;
  subtitle: string;
  icon: string;
  color: string | undefined;
}

export function designSidebarHeader(
  model: DesignSidebarModel,
  open: ChatProjectSummary | null,
  pack: DesignPackView
): DesignSidebarHeader {
  if (!open) {
    const designs = uiText("designFolders.count.designs", { count: model.designCount });
    return {
      title: uiText("design.common.designs"),
      subtitle:
        model.folders.length === 0
          ? designs
          : `${uiText("designFolders.count.projects", { count: model.folders.length })} · ${designs}`,
      icon: "palette",
      color: undefined
    };
  }
  const folder = model.folders.find((entry) => entry.designs.some((d) => d.id === open.id))?.folder;
  const caption = designTypeCaption(open, pack);
  return {
    title: open.name,
    subtitle: [folder?.name, caption].filter(Boolean).join(" · "),
    icon: designTypeIcon(open, pack),
    color: open.color ?? folder?.color
  };
}

/** Arrow-key movement among the tree's rows: the index to focus next, or null for a key the tree leaves alone. */
export function nextTreeRowIndex(key: string, index: number, count: number): number | null {
  if (count === 0) return null;
  if (key === "ArrowDown") return Math.min(count - 1, index + 1);
  if (key === "ArrowUp") return Math.max(0, index - 1);
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}
