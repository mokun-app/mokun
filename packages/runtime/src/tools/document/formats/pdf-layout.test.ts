import { describe, expect, it } from "vitest";

import { layoutPdfPage, type PdfTextItem } from "./pdf-layout.js";

const run = (x: number, y: number, str: string, size = 10): PdfTextItem => ({
  x,
  y,
  str,
  size,
  width: str.length * size * 0.5
});

describe("PDF layout reconstruction", () => {
  it("rebuilds lines and word spacing from positioned items", () => {
    const layout = layoutPdfPage(
      [run(72, 700, "Hello"), run(102, 700, "world"), run(72, 686, "second line")],
      612
    );
    expect(layout.text).toBe("Hello world\nsecond line");
  });

  it("renders aligned multi-cell rows as a table grid", () => {
    const layout = layoutPdfPage(
      [
        run(72, 530, "Posten"),
        run(250, 530, "2024"),
        run(400, 530, "2025"),
        run(72, 514, "Lizenzen"),
        run(250, 514, "12.500"),
        run(400, 514, "13.800")
      ],
      612,
      2
    );
    expect(layout.tables).toHaveLength(1);
    expect(layout.tables[0]!.index).toBe(3);
    expect(layout.tables[0]!.rows[1]!.cells).toEqual(["Lizenzen", "12.500", "13.800"]);
    expect(layout.text).toContain("| Lizenzen | 12.500 | 13.800 |");
  });

  it("reads two prose columns left-then-right instead of line-interleaved", () => {
    const left = [
      "Der Jahresbericht fasst die",
      "Ausgaben fuer Software und",
      "Hardware zusammen, bitte."
    ];
    const right = [
      "The annual report also covers",
      "maintenance agreements with",
      "the main vendors, please."
    ];
    const items = [
      ...left.map((text, i) => run(72, 700 - i * 14, text)),
      ...right.map((text, i) => run(330, 700 - i * 14, text))
    ];
    const layout = layoutPdfPage(items, 612);
    expect(layout.tables).toHaveLength(0);
    expect(layout.text).toBe(`${left.join("\n")}\n\n${right.join("\n")}`);
  });

  it("keeps paragraph gaps and returns nothing for an empty page", () => {
    expect(layoutPdfPage([], 612)).toEqual({ text: "", tables: [] });
    const layout = layoutPdfPage([run(72, 700, "First"), run(72, 640, "Second")], 612);
    expect(layout.text).toBe("First\n\nSecond");
  });
});
