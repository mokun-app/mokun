import { isRecord } from "../../utils/unknown-record.js";

/**
 * The shape every syntax tree this importer reads has (Svelte's modern AST,
 * Babel's AST under a Vue script): a record with a `type` and source offsets.
 * The fields a reader wants are narrowed by the readers, in one place each,
 * instead of trusting the parsers' loose typing at each use.
 */

export interface AstNode {
  type: string;
  start: number;
  end: number;
  [key: string]: unknown;
}

export const asNode = (value: unknown): AstNode | null =>
  isRecord(value) && typeof value.type === "string" ? (value as AstNode) : null;

export const nodesOf = (value: unknown): AstNode[] =>
  Array.isArray(value) ? value.flatMap((item) => asNode(item) ?? []) : [];
