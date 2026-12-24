/**
 * The tables of an editable deck slide: the page lists its tables and reads
 * each from the rendered layout (`deck-table-script.ts`), the plan settles the
 * grid, cells and borders (`artifact-export-pptx-tables.ts`), the page marks
 * the ones taken native, and the export writes them as PowerPoint tables
 * (`artifact-export-pptx-shapes.ts`). A table that is refused — non-text cell
 * content, a paint or layout a table cannot show, text that cannot be placed,
 * a frame that does not match — stays in the slide's pictures and text as
 * before, and the export note says which slide and why.
 */

import type { RenderPage } from "../browser-verify/render-export.js";
import {
  planTable,
  type SlideTable,
  type TableFallbackReason
} from "./artifact-export-pptx-tables.js";
import { DECK_TABLE_API, type DeckTableRead } from "../deck/deck-table-script.js";
import type { DeckSlideText } from "../deck/deck-slide-text-script.js";

export interface TableFallback {
  /** One-based. */
  slide: number;
  reason: TableFallbackReason;
}

export interface SlideTableRead {
  tables: SlideTable[];
  refused: TableFallbackReason[];
}

/**
 * The tables a slide shows. Those taken are marked native in the page, so the
 * text and layer reads that follow leave their drawing out; call
 * {@link releaseSlideTables} when the slide stays one picture after all.
 */
export async function readSlideTables(page: RenderPage, index: number): Promise<SlideTableRead> {
  const reads = await page.evaluate<DeckTableRead[]>(`${DECK_TABLE_API}.slide(${index})`);
  const tables: SlideTable[] = [];
  const refused: TableFallbackReason[] = [];
  for (const read of reads) {
    const planned = planTable(read);
    if ("refused" in planned) refused.push(planned.refused);
    else tables.push(planned);
  }
  if (tables.length > 0) {
    await page.evaluate(
      `${DECK_TABLE_API}.accept(${JSON.stringify(tables.map((table) => table.id))})`
    );
  }
  return { tables, refused };
}

export async function releaseSlideTables(page: RenderPage): Promise<void> {
  await page.evaluate(`${DECK_TABLE_API}.release()`);
}

/**
 * The text the tables of the slides show, as text boxes, so the deck's font
 * embedding sees the typefaces and characters the cells use the way it sees
 * any other text.
 */
export function tableFontUsage(tables: readonly SlideTable[]): DeckSlideText {
  return {
    width: 0,
    height: 0,
    boxes: tables.flatMap((table) =>
      table.cells.map((cell) => ({
        x: table.x,
        y: table.y,
        w: table.w,
        h: table.h,
        wrap: true,
        rtl: cell.rtl,
        indentPx: cell.indentPx,
        paragraphs: cell.paragraphs
      }))
    )
  };
}
