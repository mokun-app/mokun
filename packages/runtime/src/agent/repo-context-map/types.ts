import type { EmbeddingProvider } from "../../embeddings/embedding-provider.js";

export interface RankedSymbolTag {
  relPath: string;
  name: string;
  line: number;
  rank: number;
}

export interface RankedFileEntry {
  relPath: string;
  fileRank: number;
  symbols: RankedSymbolTag[];
}

export interface RepoContextMapInput {
  workspaceRoot: string;
  userMessage: string;
  chatPaths?: readonly string[];
  modifiedPaths?: string[];
  /** The caller sizes the map against the budget it has left (the project layer). */
  maxMapTokens: number;
  embeddingProvider?: EmbeddingProvider | undefined;
}

export interface RepoContextMapResult {
  text: string;
  prompt: string;
  source: "codegraph" | "codegraph+semantic" | "symbol-index" | "symbol-index+semantic" | "none";
  fileCount: number;
  estimatedTokens: number;
}

export interface WeightedEdge {
  from: string;
  to: string;
  weight: number;
}

export interface GraphPersonalization {
  [node: string]: number;
}
