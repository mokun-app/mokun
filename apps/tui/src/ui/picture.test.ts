import { compositeTuiLine } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";

import { PictureLayer, terminalPicture } from "./picture.js";

const BYTES = Buffer.from("a harbour at dawn".repeat(20));
const SIZE = { widthPx: 180, heightPx: 54, cells: 20 };

const written = (from: number, lines: readonly string[]) =>
  lines.map((line, at) => `\x1b[${from + at};1H\x1b[2K${line}`).join("");

describe("PictureLayer", () => {
  it("draws a picture whole beside a column of text", () => {
    const rows = terminalPicture("iterm2", BYTES, SIZE)();
    expect(rows.length).toBeGreaterThan(1);
    const joined = rows.map((row) => compositeTuiLine(row, "Changes", 40, 20, 60));
    const frame = new PictureLayer().draw(written(3, joined));
    expect(frame.split("\x1b]1337;File=")).toHaveLength(2);
    expect(frame).toContain(BYTES.toString("base64"));
    expect(frame.split("Changes")).toHaveLength(rows.length + 1);
    expect(frame).not.toContain("mokun:");
  });

  it("draws it again when one of its rows is written, from that row", () => {
    const layer = new PictureLayer();
    const rows = terminalPicture("iterm2", BYTES, SIZE)();
    layer.draw(written(3, rows));
    expect(layer.draw(written(4, [rows[1]!]))).toContain("\x1b[1A\x1b[20D\x1b]1337;File=");
    expect(layer.draw(written(9, ["other"]))).toBe(written(9, ["other"]));
  });

  it("sends Kitty the data once, and takes the picture away when its rows are gone", () => {
    const layer = new PictureLayer();
    const rows = terminalPicture("kitty", BYTES, SIZE)();
    const data = BYTES.toString("base64");
    expect(layer.draw(written(3, rows))).toContain(data);
    const moved = layer.draw(written(3, ["", ...rows]));
    expect(moved).toContain("a=p,");
    expect(moved).not.toContain(data);
    expect(
      layer.draw(
        written(
          4,
          rows.map(() => "text")
        )
      )
    ).toContain("a=d,d=i,");
    expect(layer.draw("\x1b[2J" + written(3, rows))).toContain(data);
  });
});
