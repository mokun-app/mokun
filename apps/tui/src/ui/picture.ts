/** A picture on rows of its own, for terminals that can show one. */

import {
  calculateImageRows,
  encodeITerm2,
  getCellDimensions,
  Image,
  type ImageProtocol
} from "@earendil-works/pi-tui";

const theme = { fallbackColor: (text: string) => text };

export interface PictureSize {
  widthPx: number;
  heightPx: number;
  /** Width on the screen, in columns. */
  cells: number;
}

/**
 * pi-tui turns iTerm2 pictures off in full screen, since it cannot delete or crop them. These rows
 * hold nothing else and never scroll, so the picture is written directly.
 */
function itermPicture(base64: string, { widthPx, heightPx, cells }: PictureSize): string[] {
  const rows = calculateImageRows({ widthPx, heightPx }, cells, getCellDimensions());
  const up = rows > 1 ? `\x1b[${rows - 1}A` : "";
  const picture = encodeITerm2(base64, { width: cells, height: "auto" });
  return [...new Array<string>(rows - 1).fill(""), up + picture];
}

/** The rows of a PNG, in the way this terminal understands. */
export function terminalPicture(
  protocol: ImageProtocol,
  png: Buffer,
  size: PictureSize
): () => readonly string[] {
  const base64 = png.toString("base64");
  if (protocol !== "kitty") return () => itermPicture(base64, size);
  const image = new Image(base64, "image/png", theme, { maxWidthCells: size.cells });
  return () => image.render(size.cells + 2);
}

/** Moves the picture right without writing, so that nothing is painted under it. */
export const indentPicture = (lines: readonly string[], indent: number): string[] =>
  lines.map((line) => (line && indent > 0 ? `\x1b[${indent}C${line}` : line));
