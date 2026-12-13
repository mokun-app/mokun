export const CONTRACT_MAP_JSON_REL = ".mokun/project-contracts.json";
export const CONTRACT_MAP_MD_REL = ".mokun/project-contracts.md";

export type ContractSymbolKind =
  | "function"
  | "class"
  | "interface"
  | "type"
  | "enum"
  | "const"
  | "component"
  | "struct"
  | "protocol"
  | "module"
  | "unknown";

export type ContractBindingKind = "storage" | "env" | "event" | "css";

export interface ContractSymbol {
  name: string;
  kind: ContractSymbolKind;
  path: string;
  line: number;
  exported: boolean;
}

export interface ContractBinding {
  key: string;
  kind: ContractBindingKind;
  path: string;
  line: number;
}

export interface ContractShape {
  name: string;
  path: string;
  line: number;
  properties: string[];
}

export interface ContractSignature {
  name: string;
  path: string;
  line: number;
  parameters: string[];
}

export interface ContractDriftFinding {
  severity: "error" | "warning";
  message: string;
  canonical: string;
  candidate: string;
  canonicalPath: string;
  candidatePath: string;
  similarity: number;
}

export interface ProjectContracts {
  version: 1;
  generatedAt: string;
  symbols: ContractSymbol[];
  bindings: ContractBinding[];
  shapes: ContractShape[];
  signatures: ContractSignature[];
}

export interface ContractMapUpdateResult {
  map: ProjectContracts;
  findings: ContractDriftFinding[];
}
