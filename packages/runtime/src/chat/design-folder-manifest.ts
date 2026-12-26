import fs from "node:fs";
import path from "node:path";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isProjectFolderId, nowSeconds } from "./chat-project-manifest.js";
import type { DesignFolderRecord } from "./chat-project-types.js";

export const DESIGN_FOLDER_MANIFEST = ".mokun-design-folder.json";

export function designFoldersRoot(configDir: string): string {
  return path.join(configDir, "Chat Projects", "Design Folders");
}

export function isDesignFolderRecord(value: unknown): value is DesignFolderRecord {
  const record = value as Partial<DesignFolderRecord> | null;
  return (
    !!record &&
    typeof record.id === "string" &&
    isProjectFolderId(record.id) &&
    typeof record.name === "string"
  );
}

/** A folder lives where its id says — an index restored from another Mac carries foreign paths. */
export function atFolderRoot(configDir: string, folder: DesignFolderRecord): DesignFolderRecord {
  return {
    ...folder,
    rootPath: path.join(designFoldersRoot(configDir), folder.id),
    documents: Array.isArray(folder.documents) ? folder.documents : [],
    readOnlyPaths: Array.isArray(folder.readOnlyPaths) ? folder.readOnlyPaths : []
  };
}

function readFolderManifest(folderPath: string): DesignFolderRecord | null {
  try {
    const parsed: unknown = JSON.parse(
      fs.readFileSync(path.join(folderPath, DESIGN_FOLDER_MANIFEST), "utf-8")
    );
    if (!isDesignFolderRecord(parsed)) return null;
    // The scanned directory wins over a stale id or path inside the manifest.
    const id = path.basename(folderPath);
    return {
      ...parsed,
      id,
      rootPath: folderPath,
      createdAt: typeof parsed.createdAt === "number" ? parsed.createdAt : nowSeconds(),
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : nowSeconds(),
      documents: Array.isArray(parsed.documents) ? parsed.documents : [],
      readOnlyPaths: Array.isArray(parsed.readOnlyPaths) ? parsed.readOnlyPaths : []
    };
  } catch (error) {
    noteSuppressedError("design-folder-manifest.readFolderManifest", error, "probe");
    return null;
  }
}

export function scanDesignFolders(configDir: string): DesignFolderRecord[] {
  const root = designFoldersRoot(configDir);
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith("."))
    .flatMap((d) => readFolderManifest(path.join(root, d.name)) ?? [])
    .sort((a, b) => b.createdAt - a.createdAt);
}
