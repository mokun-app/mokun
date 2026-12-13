import fs from "node:fs";
import path from "node:path";
import {
  ensureSharedChatSpace,
  readChatProjectIndex,
  readIndexForWrite,
  writeIndex
} from "./chat-project-index.js";
import { writeAtomic } from "./chat-project-manifest.js";
import { DESIGN_FOLDER_MANIFEST } from "./design-folder-manifest.js";
import type { DesignFolderRecord } from "./chat-project-types.js";

export function readDesignFolders(configDir: string): DesignFolderRecord[] {
  return readChatProjectIndex(configDir).designFolders ?? [];
}

export function findDesignFolder(configDir: string, id: string): DesignFolderRecord | undefined {
  return readDesignFolders(configDir).find((folder) => folder.id === id);
}

/** Persist one design folder: its manifest first, then the index (the commit point). */
export function saveDesignFolder(configDir: string, record: DesignFolderRecord): void {
  for (const dir of ["", "documents"]) {
    fs.mkdirSync(path.join(record.rootPath, dir), { recursive: true });
  }
  writeAtomic(path.join(record.rootPath, DESIGN_FOLDER_MANIFEST), JSON.stringify(record, null, 2));
  const index = readIndexForWrite(configDir);
  const folders = [...(index.designFolders ?? [])];
  const i = folders.findIndex((f) => f.id === record.id);
  if (i >= 0) folders[i] = record;
  else folders.unshift(record);
  writeIndex(configDir, ensureSharedChatSpace(configDir, { ...index, designFolders: folders }));
}

/** Drop a design folder from the index (its directory is the caller's to remove). */
export function removeDesignFolderFromIndex(configDir: string, id: string): void {
  const index = readIndexForWrite(configDir);
  const folders = index.designFolders ?? [];
  if (!folders.some((f) => f.id === id)) return;
  writeIndex(configDir, {
    ...index,
    designFolders: folders.filter((f) => f.id !== id)
  });
}
