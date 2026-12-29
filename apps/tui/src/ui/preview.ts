/** The picture that goes with the next message, small, on terminals that can show one. */

import {
  calculateImageRows,
  getCellDimensions,
  getImageDimensions,
  type ImageDimensions,
  type Component,
  type ImageProtocol
} from "@earendil-works/pi-tui";

import { INSET } from "./grid.js";
import { terminalPicture } from "./picture.js";

/** Largest place of a preview, in cells. @provenance design */
const PREVIEW = { columns: 32, rows: 7 };

export interface DraftPicture {
  bytes: Buffer;
  mime: string;
}

type Rows = () => readonly string[];

/** Columns that keep the whole picture inside the preview, and a small one at its own size. */
function columnsFor(size: ImageDimensions): number {
  const cell = getCellDimensions();
  const columns = Math.min(PREVIEW.columns, Math.ceil(size.widthPx / cell.widthPx));
  const rows = calculateImageRows(size, columns, cell);
  return Math.max(1, Math.floor(columns * Math.min(1, PREVIEW.rows / rows)));
}

/** Null for a picture this terminal cannot be handed as it is: Kitty takes PNG only. */
function drawn({ bytes, mime }: DraftPicture, protocol: NonNullable<ImageProtocol>): Rows | null {
  if (protocol === "kitty" && mime !== "image/png") return null;
  const size = getImageDimensions(bytes.toString("base64"), mime);
  if (!size) return null;
  return terminalPicture(protocol, bytes, { ...size, cells: columnsFor(size) });
}

export class Preview implements Component {
  /** One drawing per picture: a new one would be sent to the terminal again on every frame. */
  private readonly drawings = new WeakMap<DraftPicture, { rows: Rows | null }>();

  constructor(
    private readonly protocol: () => ImageProtocol,
    private readonly picture: () => DraftPicture | undefined,
    /** Whether a panel lies over the screen: it cannot be drawn over a picture, only over text. */
    private readonly covered: () => boolean = () => false
  ) {}

  invalidate(): void {}

  private rows(): Rows | null {
    const picture = this.picture();
    if (!picture) return null;
    const protocol = this.protocol();
    if (!protocol) return null;
    let drawing = this.drawings.get(picture);
    if (!drawing) {
      drawing = { rows: drawn(picture, protocol) };
      this.drawings.set(picture, drawing);
    }
    return drawing.rows;
  }

  shows(): boolean {
    return this.rows() !== null;
  }

  render(_width: number, indent = INSET): string[] {
    const rows = this.rows()?.();
    if (!rows) return [];
    return [...rows.map((row) => (this.covered() ? "" : " ".repeat(indent) + row)), ""];
  }
}
