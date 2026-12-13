export interface SymbolRange {
  startIndex: number;
  endIndex: number;
  startLine: number;
  nameText: string;
}

export interface ParsedDefinition {
  lineIndex: number;
  text: string;
  indentation: string;
  lineCount?: number;
}

export interface SymbolLocation {
  path: string;
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
  type: "definition" | "reference";
  kind?: string;
}

export interface FileIndexEntry {
  mtime: number;
  size: number;
  symbols: Array<{
    n: string;
    t: "d" | "r";
    k?: string;
    r: [number, number, number, number];
  }>;
}

export interface SymbolReplacement {
  path: string;
  symbol: string;
  text: string;
  type?: string;
}
