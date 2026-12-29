/**
 * Pictures in the terminal, beside text as well. pi-tui only places one that has whole rows of the
 * screen to itself, so here a picture's rows are blank and end in an invisible mark, and
 * `PictureLayer` draws the picture where its marks land in a written frame.
 */

import {
  allocateImageId,
  calculateImageRows,
  encodeITerm2,
  encodeKitty,
  getCellDimensions,
  type ImageProtocol
} from "@earendil-works/pi-tui";

export interface PictureSize {
  widthPx: number;
  heightPx: number;
  /** Width on the screen, in columns. */
  cells: number;
}

interface Drawing {
  protocol: ImageProtocol;
  base64: string;
  cells: number;
  rows: number;
}

/** Held by the rows that carry its mark: once no row holds it, the picture is let go. */
const drawings = new Map<number, WeakRef<Drawing>>();

/** The rows of a picture in a format this terminal takes. */
export function terminalPicture(
  protocol: ImageProtocol,
  bytes: Buffer,
  { cells, ...size }: PictureSize
): () => readonly string[] {
  const id = allocateImageId();
  const drawing: Drawing = { protocol, base64: bytes.toString("base64"), cells, rows: 1 };
  drawings.set(id, new WeakRef(drawing));
  return () => {
    drawing.rows = calculateImageRows(size, cells, getCellDimensions());
    // The mark stands behind the picture, so that what follows it is not written over the picture,
    // and before a blank, since joining columns drops a mark that ends its row.
    return Array.from(
      { length: drawing.rows },
      (_, row) => `${" ".repeat(cells)}\x1b_mokun:${id};${row}\x07 `
    );
  };
}

const MARK = /\x1b_mokun:(\d+);(\d+)\x07/g;
/** How pi-tui begins each row it writes. */
const ROW_START = /\x1b\[(\d+);1H\x1b\[2K/;
const CLEAR = "\x1b[2J";
const SAVE = "\x1b7";
const RESTORE = "\x1b8";

const kitty = (command: string): string => `\x1b_G${command},q=2\x1b\\`;

/** Stands between pi-tui and the terminal, and knows which pictures are on the screen. */
export class PictureLayer {
  /** The picture on each row of the screen. */
  private readonly shown = new Map<number, number>();
  /** Kitty keeps a picture's data, which then only has to be placed again. */
  private readonly sent = new Set<number>();

  /** The frame with its pictures in place. */
  draw(frame: string): string {
    if (!this.shown.size && !frame.includes("\x1b_mokun:")) return frame;
    const before = new Set(this.shown.values());
    if (frame.includes(CLEAR)) {
      this.shown.clear();
      this.sent.clear();
    }
    const parts = frame.split(new RegExp(`(?=${ROW_START.source.replace("(", "(?:")})`));
    // A written row wipes its strip of an iTerm2 picture, so the last one draws the whole picture.
    const last = new Map<number, number>();
    parts.forEach((part, index) => {
      const id = this.note(part);
      if (id !== undefined) last.set(id, index);
    });
    const drawn = parts.map((part, index) =>
      part.replace(MARK, (_, id: string, row: string) =>
        last.get(Number(id)) === index ? this.place(Number(id), Number(row)) : ""
      )
    );
    const now = new Set(this.shown.values());
    const gone = [...before].filter((id) => !now.has(id) && drawingOf(id)?.protocol !== "iterm2");
    return gone.map((id) => kitty(`a=d,d=i,i=${id}`)).join("") + drawn.join("");
  }

  /** The picture on a written row, remembered for that row. */
  private note(part: string): number | undefined {
    const id = [...part.matchAll(MARK)].at(-1)?.[1];
    const row = ROW_START.exec(part)?.[1];
    if (row && id) this.shown.set(Number(row), Number(id));
    else if (row) this.shown.delete(Number(row));
    return id === undefined ? undefined : Number(id);
  }

  /** Draws from the mark's place: up to the picture's first row, back to its first column. */
  private place(id: number, row: number): string {
    const drawing = drawingOf(id);
    if (!drawing) return "";
    const up = row > 0 ? `\x1b[${row}A` : "";
    return `${SAVE}${up}\x1b[${drawing.cells}D${this.encoded(id, drawing)}${RESTORE}`;
  }

  private encoded(id: number, { protocol, base64, cells, rows }: Drawing): string {
    if (protocol !== "kitty") return encodeITerm2(base64, { width: cells, height: "auto" });
    const elsewhere = kitty(`a=d,d=i,i=${id}`);
    if (this.sent.has(id)) return elsewhere + kitty(`a=p,i=${id},c=${cells},r=${rows},C=1`);
    this.sent.add(id);
    return encodeKitty(base64, { columns: cells, rows, imageId: id, moveCursor: false });
  }
}

function drawingOf(id: number): Drawing | undefined {
  const drawing = drawings.get(id)?.deref();
  if (!drawing) drawings.delete(id);
  return drawing;
}
