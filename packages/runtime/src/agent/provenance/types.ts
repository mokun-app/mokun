export type ProvenanceClass = "untrusted_origin" | "neutral_conduit" | "trusted";

export interface ToolResultProvenance {
  toolName: string;
  provenanceClass: ProvenanceClass;
  urls: string[];
  domains: string[];
  /** Ascending 32-bit shingle hashes (`buildShingleHashes`). */
  shingleHashes: Uint32Array;
  reenteredFromTaintedPath?: string;
}
