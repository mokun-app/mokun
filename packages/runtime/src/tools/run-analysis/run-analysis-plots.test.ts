import { describe, expect, it } from "vitest";

import { selectPlots, slugPlotFileName, MAX_PLOT_BYTES } from "./run-analysis-plots.js";

describe("slugPlotFileName", () => {
  it("sanitizes model-provided names to safe slugs", () => {
    expect(slugPlotFileName("My Chart..PNG", new Set())).toBe("my-chart.png");
    expect(slugPlotFileName("../../etc/passwd.png", new Set())).toBe("passwd.png");
    // Node treats dotfiles as extension-less; selectPlots drops them upstream
    // ("" is not a supported plot extension) — slug only guarantees a safe name.
    expect(slugPlotFileName(".svg", new Set())).toBe("svg");
    expect(slugPlotFileName("  ", new Set())).toBe("plot");
  });

  it.each([
    ["Продажи по месяцам.png", "продажи-по-месяцам.png"],
    ["月次売上.png", "月次売上.png"],
    ["مبيعات الشهر.png", "مبيعات-الشهر.png"]
  ])("keeps the letters of any script in a plot name (%s)", (raw, expected) => {
    expect(slugPlotFileName(raw, new Set())).toBe(expected);
  });

  it("gives a name with no letters a stable name of its own", () => {
    const a = slugPlotFileName("★★★.png", new Set());
    expect(a).toMatch(/^plot-[0-9a-f]{8}\.png$/);
    expect(slugPlotFileName("★★★.png", new Set())).toBe(a);
    expect(slugPlotFileName("☆☆☆.png", new Set())).not.toBe(a);
  });

  it("de-duplicates with numeric suffixes", () => {
    const taken = new Set(["umsatz.png"]);
    expect(slugPlotFileName("umsatz.png", taken)).toBe("umsatz-2.png");
    taken.add("umsatz-2.png");
    expect(slugPlotFileName("umsatz.png", taken)).toBe("umsatz-3.png");
  });

  it("caps the base length", () => {
    const name = slugPlotFileName(`${"x".repeat(200)}.png`, new Set());
    expect(name.length).toBeLessThanOrEqual(52);
  });
});

describe("selectPlots", () => {
  const entries = (names: string[]): Array<{ name: string; size: number }> =>
    names.map((name) => ({ name, size: 1000 }));

  it("keeps supported formats and slugs them uniquely", () => {
    const { kept, dropped } = selectPlots(entries(["A.png", "b.svg", "c.pdf"]));
    expect(dropped).toHaveLength(0);
    expect(kept.map((plot) => plot.fileName)).toEqual(["a.png", "b.svg", "c.pdf"]);
  });

  it("drops unsupported extensions with a reason and leaves data files to the data finalizer", () => {
    const { kept, dropped } = selectPlots(entries(["chart.png", "data.csv", "script.py"]));
    expect(kept).toHaveLength(1);
    expect(dropped.map((d) => d.fileName)).toEqual(["script.py"]);
    expect(dropped[0]!.reason).toContain("unsupported plot format");
  });

  it("drops oversized plots", () => {
    const { kept, dropped } = selectPlots([
      { name: "big.png", size: MAX_PLOT_BYTES + 1 },
      { name: "ok.png", size: 100 }
    ]);
    expect(kept.map((p) => p.fileName)).toEqual(["ok.png"]);
    expect(dropped[0]!.reason).toContain("byte");
  });

  it("caps the number of plots per run", () => {
    const { kept, dropped } = selectPlots(
      entries(["1.png", "2.png", "3.png", "4.png", "5.png", "6.png", "7.png"])
    );
    expect(kept).toHaveLength(6);
    expect(dropped).toEqual([{ fileName: "7.png", reason: "plot cap 6 per run" }]);
  });

  it("respects custom limits (used by tests and future callers)", () => {
    const { kept, dropped } = selectPlots(entries(["a.png", "b.png"]), {
      maxCount: 1,
      maxBytes: MAX_PLOT_BYTES
    });
    expect(kept.map((p) => p.fileName)).toEqual(["a.png"]);
    expect(dropped).toEqual([{ fileName: "b.png", reason: "plot cap 1 per run" }]);
  });
});
