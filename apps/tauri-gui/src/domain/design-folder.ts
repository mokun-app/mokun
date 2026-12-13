/**
 * Wire readers for design folders (UI: "Project"): the groups of the Design
 * tab's sidebar, listed beside the chat projects (`listProjects.designFolders`).
 * Pure and tolerant — the runtime owns every rule; these only validate shape,
 * and one malformed entry never hides the others.
 */

import { isRecord } from "./is-record.js";

export interface DesignFolderView {
  id: string;
  name: string;
  /** Phosphor icon id; absent shows the folder glyph. */
  icon?: string;
  /** Palette color id; absent falls back to the theme accent. */
  color?: string;
  pinned?: boolean;
  /** Seconds. */
  createdAt: number;
  /** Seconds. */
  updatedAt: number;
  rootPath?: string;
  /** Pack or library id of the folder's design system; its designs inherit it. */
  designSystem?: string;
  /** Title of a design system the user imported (set by the runtime only). */
  importedDesignSystem?: string;
  readOnlyPathCount: number;
  documentCount: number;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

/** One folder record; only `id` and `name` are required (an older or newer runtime differs in the rest). */
export function readDesignFolder(value: unknown): DesignFolderView | null {
  if (!isRecord(value)) return null;
  const id = text(value.id);
  if (!id || typeof value.name !== "string") return null;
  const createdAt = typeof value.createdAt === "number" ? value.createdAt : 0;
  return {
    id,
    name: value.name,
    ...(text(value.icon) ? { icon: text(value.icon)! } : {}),
    ...(text(value.color) ? { color: text(value.color)! } : {}),
    ...(value.pinned === true ? { pinned: true } : {}),
    createdAt,
    updatedAt: typeof value.updatedAt === "number" ? value.updatedAt : createdAt,
    ...(text(value.rootPath) ? { rootPath: text(value.rootPath)! } : {}),
    ...(text(value.designSystem) ? { designSystem: text(value.designSystem)! } : {}),
    ...(text(value.importedDesignSystem)
      ? { importedDesignSystem: text(value.importedDesignSystem)! }
      : {}),
    readOnlyPathCount: count(value.readOnlyPathCount),
    documentCount: count(value.documentCount)
  };
}

/** `listProjects.designFolders`; absent (an older runtime) is no folders. */
export function readDesignFolders(value: unknown): DesignFolderView[] {
  return (Array.isArray(value) ? value : []).flatMap((entry) => {
    const folder = readDesignFolder(entry);
    return folder ? [folder] : [];
  });
}
