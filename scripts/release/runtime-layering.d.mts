export const REPO_ROOT: string;
export const RUNTIME_SRC: string;
export const LAYERING_BASELINE_PATH: string;
export const ENTRY_FOLDER: string;
export const RUNTIME_LAYERS: Array<{ name: string; folders: string[] }>;

export interface RuntimeImportEdge {
  from: string;
  to: string;
  kind: "value" | "type";
}
export interface UpwardEdges {
  value: string[];
  type: string[];
  mutual: string[];
  unlayered: string[];
}

export function layerOf(folder: string): number | undefined;
export function folderOf(relPath: string): string;
export function runtimeImportEdges(srcDir?: string): {
  files: string[];
  edges: RuntimeImportEdge[];
};
export function upwardEdges(edges: readonly RuntimeImportEdge[]): UpwardEdges;
export function mutualFolderPairs(edges: readonly RuntimeImportEdge[]): string[];
export function measureLayering(srcDir?: string): UpwardEdges;
