/** Rows of the chat, some of which open or shut something when clicked. */

export interface Hit {
  /** Names it while the rows around it change. */
  key: string;
  click(): void;
}

/** A word of a row that does something of its own when clicked. */
export interface Spot extends Hit {
  /** First column, and how many it takes. */
  from: number;
  width: number;
}

export interface Row {
  text: string;
  /** What a click on the row does. */
  hit?: Hit;
  spots?: readonly Spot[];
  /** A row of a code block, or the edge above or below it. */
  code?: "top" | "line" | "bottom";
}

export const plainRows = (rows: readonly string[]): Row[] => rows.map((text) => ({ text }));

/** Blocks under each other with one blank row between them; empty blocks leave no gap. */
export function stacked(blocks: ReadonlyArray<readonly Row[]>): Row[] {
  return blocks
    .filter((block) => block.length > 0)
    .flatMap((block, index) => (index ? [{ text: "" }, ...block] : [...block]));
}

/** Puts something in front of every row. */
export const behind = (rows: readonly Row[], lead: (row: Row) => string): Row[] =>
  rows.map((row) => ({ ...row, text: lead(row) + row.text }));
