/** Rows of the chat, some of which open or shut something when clicked. */

export interface Row {
  text: string;
  /** What a click on the row does; the key names it while the rows around it change. */
  hit?: { key: string; click(): void };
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
