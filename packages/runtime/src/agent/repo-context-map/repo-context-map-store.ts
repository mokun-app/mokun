import path from "node:path";
import { writeFileAtomicAsync } from "../../utils/atomic-write.js";
import {
  openHarnessOwnedDir,
  readHarnessOwnedText
} from "../../tools/workspace-write/harness-fs.js";
import type { RepoContextMapResult } from "./types.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export const REPO_CONTEXT_MAP_MD_REL = ".mokun/repo-context-map.md";
export const REPO_CONTEXT_MAP_META_REL = ".mokun/repo-context-map.meta.json";

export interface RepoContextMapMeta {
  updatedAt: string;
  source: RepoContextMapResult["source"];
  estimatedTokens: number;
  fileCount: number;
}

export async function saveRepoContextMapArtifact(
  workspaceRoot: string,
  mapText: string,
  meta: RepoContextMapMeta
): Promise<void> {
  await openHarnessOwnedDir(workspaceRoot, ".mokun");
  await writeFileAtomicAsync(path.join(workspaceRoot, REPO_CONTEXT_MAP_MD_REL), mapText + "\n");
  await writeFileAtomicAsync(
    path.join(workspaceRoot, REPO_CONTEXT_MAP_META_REL),
    JSON.stringify(meta, null, 2) + "\n"
  );
}

export function loadRepoContextMapArtifact(
  workspaceRoot: string
): { text: string; meta: RepoContextMapMeta } | null {
  try {
    const text = readHarnessOwnedText(workspaceRoot, REPO_CONTEXT_MAP_MD_REL);
    const metaRaw = readHarnessOwnedText(workspaceRoot, REPO_CONTEXT_MAP_META_REL);
    if (text === null || metaRaw === null) return null;
    const meta = JSON.parse(metaRaw) as RepoContextMapMeta;
    return { text, meta };
  } catch (error) {
    noteSuppressedError("repo-context-map-store.loadRepoContextMapArtifact", error, "probe");
    return null;
  }
}
