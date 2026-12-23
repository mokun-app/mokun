/**
 * The models on this computer, read from the folders themselves: there is no
 * list beside them that could disagree. A file still being downloaded has
 * another ending and is not seen.
 */

import { readdir, stat } from "node:fs/promises";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import { localModelId, readGgufRepository, type GgufFile, type GgufVersion } from "./gguf-files.js";
import { readGgufHeader, type GgufHeader } from "./gguf-header.js";
import { repoFolders, type ModelRoot, type ModelRootKind, type RepoFolder } from "./model-roots.js";

export interface InstalledModel {
  /** `owner/repo:version`, the id chats use. */
  id: string;
  repo: string;
  version: GgufVersion;
  /** Folder of the repository; the version's paths are relative to it. */
  dir: string;
  root: ModelRootKind;
  /** The file the engine opens. */
  file: string;
  /** The file that lets the model see images. */
  projector?: GgufFile & { file: string };
  header: GgufHeader;
}

/** What a header is remembered by: a replaced file is another one. */
const headers = new Map<string, Promise<GgufHeader | null>>();

function headerOf(file: string, size: number, mtimeMs: number): Promise<GgufHeader | null> {
  const key = `${file}\0${size}\0${mtimeMs}`;
  let header = headers.get(key);
  if (!header) {
    header = readGgufHeader(file).catch((error: unknown) => {
      noteSuppressedError("model-store.header", error, "best-effort");
      headers.delete(key);
      return null;
    });
    headers.set(key, header);
  }
  return header;
}

async function ggufFilesIn(dir: string): Promise<GgufFile[]> {
  let names: string[];
  try {
    names = await readdir(dir, { recursive: true });
  } catch (error) {
    noteSuppressedError("model-store.files", error, "probe");
    return [];
  }
  const files = names
    .filter((name) => name.toLowerCase().endsWith(".gguf"))
    .map(async (name): Promise<GgufFile[]> => {
      try {
        const { size } = await stat(path.join(dir, name));
        return [{ path: name.split(path.sep).join("/"), size }];
      } catch (error) {
        // A link into a cache whose file was cleaned up.
        noteSuppressedError("model-store.stat", error, "probe");
        return [];
      }
    });
  return (await Promise.all(files)).flat();
}

async function modelsIn(root: ModelRoot, { repo, dir }: RepoFolder): Promise<InstalledModel[]> {
  const { versions, projectors } = readGgufRepository(repo, await ggufFilesIn(dir));
  const [projector] = projectors;
  const models = versions.map(async (version): Promise<InstalledModel[]> => {
    const file = path.join(dir, version.files[0]!.path);
    const { size, mtimeMs } = await stat(file);
    const header = await headerOf(file, size, mtimeMs);
    // Adapters and helper models may be named like a version; their header says what they are.
    if (!header || (header.type && header.type !== "model")) return [];
    return [
      {
        id: localModelId(repo, version.label),
        repo,
        version,
        dir,
        root: root.kind,
        file,
        ...(projector ? { projector: { ...projector, file: path.join(dir, projector.path) } } : {}),
        header
      }
    ];
  });
  return (await Promise.all(models)).flat();
}

/** Every model the roots hold, or those of one repository; of the same model in two roots the first counts. */
export async function installedModels(
  roots: readonly ModelRoot[],
  onlyRepo?: string
): Promise<InstalledModel[]> {
  const byId = new Map<string, InstalledModel>();
  for (const root of roots) {
    const repos = (await repoFolders(root)).filter(({ repo }) => !onlyRepo || repo === onlyRepo);
    const found = (await Promise.all(repos.map((repo) => modelsIn(root, repo)))).flat();
    for (const model of found) if (!byId.has(model.id)) byId.set(model.id, model);
  }
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}
