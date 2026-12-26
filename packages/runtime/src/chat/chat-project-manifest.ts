import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  CHAT_PROJECT_FOLDERS_DIR,
  CHAT_PROJECT_MANIFEST,
  CHAT_PROJECTS_DIR
} from "../workspace/chat-session-layout.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type { ProjectRecord } from "./chat-project-types.js";

export function projectsRoot(configDir: string): string {
  return path.join(configDir, CHAT_PROJECTS_DIR, CHAT_PROJECT_FOLDERS_DIR);
}

export function writeAtomic(filePath: string, content: string): void {
  const tmp = `${filePath}.tmp-${randomBytes(4).toString("hex")}`;
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, filePath);
}

export function nowSeconds(): number {
  return Date.now() / 1000; // seconds, matching the Swift model
}

function readManifest(rootPath: string): Partial<ProjectRecord> | null {
  try {
    const parsed: unknown = JSON.parse(
      fs.readFileSync(path.join(rootPath, CHAT_PROJECT_MANIFEST), "utf-8")
    );
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch (error) {
    noteSuppressedError("chat-project-manifest.readManifest", error, "probe");
    return null;
  }
}

/** A project id names one folder under `Projects/` — never a path. */
export function isProjectFolderId(id: string): boolean {
  return (
    id.length > 0 && id !== "." && id !== ".." && path.basename(id) === id && !id.includes("\\")
  );
}

/** Fold the agent-writable manifest fields over an index record. */
export function withManifest(record: ProjectRecord): ProjectRecord {
  const manifest = readManifest(record.rootPath);
  if (!manifest || (manifest.id !== undefined && manifest.id !== record.id)) return record;
  return {
    ...record,
    ...(manifest.instructions !== undefined ? { instructions: manifest.instructions } : {}),
    ...(Array.isArray(manifest.documents) ? { documents: manifest.documents } : {})
  };
}

/**
 * The record a project folder's manifest describes (index recovery). The
 * manifest sits in the agent-writable folder, so only descriptive fields come
 * back; what grants reach (`memoryLinks`, `readOnlyPaths`, the brief's
 * file list) never do — the user re-grants those. The scanned folder wins over a
 * stale `rootPath`.
 */
export function recordFromManifest(folderPath: string): ProjectRecord | null {
  const manifest = readManifest(folderPath);
  if (!manifest?.id || typeof manifest.name !== "string") return null;
  const text = (value: unknown): string | undefined =>
    typeof value === "string" ? value : undefined;
  const optionalText = (value: unknown): string | null | undefined =>
    value === null ? null : text(value);
  const fields = {
    instructions: optionalText(manifest.instructions),
    icon: optionalText(manifest.icon),
    color: optionalText(manifest.color),
    pinned: typeof manifest.pinned === "boolean" ? manifest.pinned : undefined,
    designSystem: text(manifest.designSystem),
    importedDesignSystem: text(manifest.importedDesignSystem),
    followsDefaultDesignSystem:
      typeof manifest.followsDefaultDesignSystem === "boolean"
        ? manifest.followsDefaultDesignSystem
        : undefined,
    archivedAt: typeof manifest.archivedAt === "number" ? manifest.archivedAt : undefined,
    seedSessionId: optionalText(manifest.seedSessionId),
    pendingBrief: optionalText(manifest.pendingBrief),
    design: manifest.design && typeof manifest.design === "object" ? manifest.design : undefined
  };
  return {
    ...(Object.fromEntries(
      Object.entries(fields).filter(([, value]) => value !== undefined)
    ) as Partial<ProjectRecord>),
    id: manifest.id,
    name: manifest.name,
    summary: typeof manifest.summary === "string" ? manifest.summary : "",
    rootPath: folderPath,
    createdAt: typeof manifest.createdAt === "number" ? manifest.createdAt : nowSeconds(),
    updatedAt: typeof manifest.updatedAt === "number" ? manifest.updatedAt : nowSeconds(),
    documents: Array.isArray(manifest.documents) ? manifest.documents : [],
    readOnlyPaths: []
  };
}

export function writeManifest(record: ProjectRecord): void {
  for (const dir of ["", "artifacts", "uploads", "documents"]) {
    fs.mkdirSync(path.join(record.rootPath, dir), { recursive: true });
  }
  const { workingFolder: _indexOnly, ...manifest } = record;
  writeAtomic(path.join(record.rootPath, CHAT_PROJECT_MANIFEST), JSON.stringify(manifest, null, 2));
}

export function scanManifests(configDir: string): ProjectRecord[] {
  const root = projectsRoot(configDir);
  const folders = fs.existsSync(root)
    ? fs
        .readdirSync(root, { withFileTypes: true })
        .filter((d) => d.isDirectory() && !d.name.startsWith("."))
    : [];
  const records: ProjectRecord[] = [];
  for (const folder of folders) {
    const record = recordFromManifest(path.join(root, folder.name));
    if (record) records.push(record);
  }
  return records.sort((a, b) => b.createdAt - a.createdAt);
}
