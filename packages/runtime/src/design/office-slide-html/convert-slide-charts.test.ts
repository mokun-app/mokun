import { describe, expect, it } from "vitest";

import { frame, type DeckSpec } from "../fixtures/office/build-slide-deck.js";
import { convertDeck as convert } from "../fixtures/office/convert-slide.js";
import { probe } from "../fixtures/office/slide-probe.js";
import { parseDesignChartDeclaration } from "../../tools/chart/design-chart-declaration.js";

const CHART_URI = "http://schemas.openxmlformats.org/drawingml/2006/chart";
const A = "http://schemas.openxmlformats.org/drawingml/2006/main";

const cache = (kind: "str" | "num", values: Array<string | number>, formatCode = ""): string =>
  `<c:${kind}Cache>${formatCode ? `<c:formatCode>${formatCode}</c:formatCode>` : ""}<c:ptCount val="${values.length}"/>${values.map((v, i) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`).join("")}</c:${kind}Cache>`;

const series = (name: string, categories: string[], values: number[], paint = ""): string =>
  `<c:ser><c:idx val="0"/><c:tx><c:strRef><c:f>x</c:f>${cache("str", [name])}</c:strRef></c:tx>${paint}<c:cat><c:strRef><c:f>x</c:f>${cache("str", categories)}</c:strRef></c:cat><c:val><c:numRef><c:f>x</c:f>${cache("num", values)}</c:numRef></c:val></c:ser>`;

const chartPart = (plot: string, extra = "", space = ""): string =>
  `<?xml version="1.0"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="${A}"><c:chart>${extra}<c:plotArea>${plot}</c:plotArea></c:chart>${space}</c:chartSpace>`;

describe("convertSlideToHtml: charts", () => {
  const chartDeck = (part: string): DeckSpec => ({
    layouts: [{ name: "L" }],
    parts: { "ppt/charts/chart1.xml": part },
    slides: [
      {
        layout: 1,
        rels: [["rId5", "chart", "../charts/chart1.xml"]],
        shapes: frame(
          "Revenue",
          { x: 1_000_000, y: 1_000_000, cx: 6_000_000, cy: 3_000_000 },
          CHART_URI,
          '<c:chart r:id="rId5"/>'
        )
      }
    ]
  });
  const declared = (html: string): unknown => {
    const json =
      /<script type="application\/json" data-mokun-chart-data[^>]*>([\s\S]*?)<\/script>/.exec(
        html
      )![1]!;
    expect(parseDesignChartDeclaration(json).ok).toBe(true);
    return JSON.parse(json);
  };

  it("declares a clustered column chart from the cached values, with series colors and token substitution", async () => {
    const plot = `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>${series("Plan", ["North", "South"], [4, 7], '<c:spPr><a:solidFill><a:srgbClr val="D9480F"/></a:solidFill></c:spPr>')}${series("Actual", ["North", "South"], [3, 8.5])}<c:dLbls><c:showVal val="1"/></c:dLbls></c:barChart><c:valAx><c:scaling><c:min val="0"/><c:max val="10"/></c:scaling><c:majorGridlines><c:spPr><a:ln><a:solidFill><a:srgbClr val="CBD5E1"/></a:solidFill></a:ln></c:spPr></c:majorGridlines><c:title><c:tx><c:rich><a:p><a:r><a:t>Mio EUR</a:t></a:r></a:p></c:rich></c:tx></c:title></c:valAx>`;
    const { html, notes } = await convert(
      chartDeck(chartPart(plot, '<c:legend><c:legendPos val="b"/></c:legend>'))
    );
    expect(probe(html, "Revenue").attrs).toContain("data-mokun-chart");
    expect(declared(html)).toEqual({
      kind: "column",
      categories: ["North", "South"],
      series: [
        { name: "Plan", values: [4, 7], color: "var(--accent)" },
        { name: "Actual", values: [3, 8.5], color: "#1c7c7d" }
      ],
      axis: { min: 0, max: 10, title: "Mio EUR", grid: "#cbd5e1", scale: "office" },
      legend: "bottom",
      labels: true
    });
    expect(notes).toEqual([]);
    const chart = probe(html, "Revenue");
    expect(chart.inner).toContain("<svg");
    // the declared colors paint the bars, the bounds the axis, the gridline color the grid
    expect(chart.inner).toContain('fill="var(--accent)"');
    expect(chart.inner).toContain('fill="#1c7c7d"');
    expect(chart.inner).toContain('stroke="#cbd5e1"');
    expect(chart.inner).toContain(">10</text>");
    // labels on, legend at the bottom: both series named
    expect(chart.inner).toContain(">Plan</text>");
    expect(chart.inner).toContain(">8.5</text>");
    expect(chart.style.color).toBe("var(--ink)");
  });

  it("declares horizontal stacked bars, lines, doughnuts with point colors, and scatter", async () => {
    const stacked = `<c:barChart><c:barDir val="bar"/><c:grouping val="stacked"/>${series("A", ["x", "y"], [1, 2])}${series("B", ["x", "y"], [3, 4])}</c:barChart>`;
    expect(declared((await convert(chartDeck(chartPart(stacked)))).html)).toMatchObject({
      kind: "bar",
      horizontal: true,
      stacked: true,
      legend: false
    });
    const line = `<c:lineChart><c:grouping val="standard"/>${series("Trend", ["a", "b", "c"], [1, 3, 2], '<c:spPr><a:ln w="28575"><a:solidFill><a:srgbClr val="5B8E3A"/></a:solidFill></a:ln></c:spPr>')}</c:lineChart>`;
    expect(declared((await convert(chartDeck(chartPart(line)))).html)).toMatchObject({
      kind: "line",
      series: [{ color: "#5b8e3a" }]
    });
    const ring = `<c:doughnutChart>${series("Share", ["a", "b", "c"], [50, 30, 20]).replace("<c:cat>", '<c:dPt><c:idx val="1"/><c:spPr><a:solidFill><a:srgbClr val="F2C14E"/></a:solidFill></c:spPr></c:dPt><c:cat>')}</c:doughnutChart>`;
    expect(declared((await convert(chartDeck(chartPart(ring)))).html)).toMatchObject({
      kind: "doughnut",
      colors: ["var(--accent)", "#f2c14e", "#f2c14e"]
    });
    const scatter = `<c:scatterChart><c:ser><c:idx val="0"/><c:tx><c:v>Pts</c:v></c:tx><c:xVal><c:numRef><c:f>x</c:f>${cache("num", [1, 2, 3])}</c:numRef></c:xVal><c:yVal><c:numRef><c:f>y</c:f>${cache("num", [2, 4, 3])}</c:numRef></c:yVal></c:ser></c:scatterChart>`;
    expect(declared((await convert(chartDeck(chartPart(scatter)))).html)).toMatchObject({
      kind: "scatter",
      series: [{ name: "Pts", x: [1, 2, 3], values: [2, 4, 3] }]
    });
  });

  it("carries the chart's own formatting: bar spacing, text, plot fill, label placement and axis units", async () => {
    const plot = `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>${series("Plan", ["North", "South"], [4, 7], '<c:spPr><a:solidFill><a:srgbClr val="D9480F"/></a:solidFill></c:spPr>')}${series("Actual", ["North", "South"], [3, 8.5])}<c:dLbls><c:numFmt formatCode="0.0" sourceLinked="0"/><c:dLblPos val="outEnd"/><c:showVal val="1"/></c:dLbls><c:gapWidth val="80"/><c:overlap val="-10"/></c:barChart><c:catAx><c:spPr><a:ln><a:solidFill><a:srgbClr val="7F7F7F"/></a:solidFill></a:ln></c:spPr></c:catAx><c:valAx><c:majorGridlines/><c:minorGridlines><c:spPr><a:ln><a:solidFill><a:srgbClr val="EEEEEE"/></a:solidFill></a:ln></c:spPr></c:minorGridlines><c:txPr><a:bodyPr/><a:p><a:pPr><a:defRPr sz="1200"><a:solidFill><a:srgbClr val="404040"/></a:solidFill><a:latin typeface="Calibri"/></a:defRPr></a:pPr></a:p></c:txPr><c:majorUnit val="2"/><c:minorUnit val="0.5"/></c:valAx><c:spPr><a:solidFill><a:srgbClr val="F7F7F7"/></a:solidFill></c:spPr>`;
    const { html } = await convert(
      chartDeck(chartPart(plot, '<c:legend><c:legendPos val="t"/></c:legend>'))
    );
    expect(declared(html)).toMatchObject({
      gap: 80,
      overlap: -10,
      // 12 pt at the stage's 2 px per pt (the 16:9 slide is 12192000 EMU wide on a 1920 px stage)
      text: { font: "'Calibri'", size: 24, color: "#404040" },
      plot: "#f7f7f7",
      labelStyle: { position: "outside", format: "0.0" },
      axis: { scale: "office", major: 2, minor: 0.5, minorGrid: "#eeeeee", line: "#7f7f7f" },
      legend: "top"
    });
    const svg = probe(html, "Revenue").inner;
    expect(svg).toContain("font-family=\"'Calibri', ");
    expect(svg).toContain('font-size="24" fill="#404040"');
    expect(svg).toContain('fill="#f7f7f7"');
    expect(svg).toContain('stroke="#eeeeee"');
    // the label format and the major unit: 0, 2, 4 ... and 8.5 printed with one decimal
    expect(svg).toContain(">8.5</text>");
    expect(svg).toContain(">3.0</text>");
    expect(svg).toContain(">10</text>");
    expect(svg).not.toContain(">9</text>");
  });

  it("resolves the chart's colors through its own color map override", async () => {
    const text = (slot: string) =>
      `<c:txPr><a:bodyPr/><a:p><a:pPr><a:defRPr sz="1000"><a:solidFill><a:schemeClr val="${slot}"/></a:solidFill></a:defRPr></a:pPr></a:p></c:txPr>`;
    const plot = `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>${series("A", ["x", "y"], [1, 2])}</c:barChart><c:valAx>${text("tx1")}</c:valAx>`;
    const plain = declared((await convert(chartDeck(chartPart(plot)))).html) as {
      text: { color: string };
    };
    expect(plain.text.color).toBe("var(--ink)");
    const flipped = `<c:clrMapOvr><a:overrideClrMapping bg1="dk1" tx1="lt1" bg2="dk2" tx2="lt2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></c:clrMapOvr>`;
    const own = declared((await convert(chartDeck(chartPart(plot, "", flipped)))).html) as {
      text: { color: string };
    };
    expect(own.text.color).not.toBe("var(--ink)");
    expect(own.text.color).toMatch(/^(#ffffff|var\(--)/);
  });

  it("declares an automatic axis as Office's, and honors the units the part names", async () => {
    const plot = (axis: string) =>
      `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>${series("A", ["x", "y"], [2.5, 5])}</c:barChart><c:valAx>${axis}</c:valAx>`;
    const auto = await convert(chartDeck(chartPart(plot("<c:scaling/>"))));
    expect(declared(auto.html)).toMatchObject({ axis: { scale: "office" } });
    const svg = probe(auto.html, "Revenue").inner;
    // 5.0 plus 5 % headroom runs the axis to 6 in steps of 1
    expect(svg).toContain(">6</text>");
    expect(svg).not.toContain(">7</text>");
    const unit = await convert(
      chartDeck(chartPart(plot('<c:scaling><c:max val="8"/></c:scaling><c:majorUnit val="2"/>')))
    );
    const ticks = [
      ...probe(unit.html, "Revenue").inner.matchAll(/text-anchor="end"[^>]*>([\d.]+)<\/text>/g)
    ];
    expect(ticks.map((m) => m[1])).toEqual(["0", "2", "4", "6", "8"]);
  });

  it("draws area charts, plain and stacked, and a doughnut with its hole, with no substitution note", async () => {
    const area = (grouping: string) =>
      `<c:areaChart><c:grouping val="${grouping}"/>${series("A", ["a", "b", "c"], [1, 3, 2], '<c:spPr><a:solidFill><a:srgbClr val="D9480F"/></a:solidFill></c:spPr>')}${series("B", ["a", "b", "c"], [2, 1, 3], '<c:spPr><a:solidFill><a:srgbClr val="1C7C7D"/></a:solidFill></c:spPr>')}</c:areaChart>`;
    const plain = await convert(chartDeck(chartPart(area("standard"))));
    expect(declared(plain.html)).toMatchObject({ kind: "area" });
    expect(plain.notes).toEqual([]);
    expect(
      probe(plain.html, "Revenue").inner.match(
        /<path d="M[^"]*Z" fill="var\(--accent\)" fill-opacity="0.8"/g
      )
    ).toHaveLength(1);
    const stacked = await convert(chartDeck(chartPart(area("stacked"))));
    expect(declared(stacked.html)).toMatchObject({ kind: "area", stacked: true });
    expect(stacked.notes).toEqual([]);
    const ring = `<c:doughnutChart>${series("Share", ["a", "b"], [60, 40])}<c:holeSize val="50"/></c:doughnutChart>`;
    const donut = await convert(chartDeck(chartPart(ring)));
    expect(declared(donut.html)).toMatchObject({ kind: "doughnut", hole: 50 });
    const radii = [...probe(donut.html, "Revenue").inner.matchAll(/ A([\d.]+),/g)].map((m) =>
      Number(m[1])
    );
    expect(Math.min(...radii) / Math.max(...radii)).toBeCloseTo(0.5, 1);
  });

  it("turns a chart it cannot declare into an image slot with a note", async () => {
    const combo = `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>${series("A", ["x"], [1])}</c:barChart><c:lineChart><c:grouping val="standard"/>${series("B", ["x"], [2])}</c:lineChart>`;
    const radar = `<c:radarChart>${series("A", ["x"], [1])}</c:radarChart>`;
    const percentArea = `<c:areaChart><c:grouping val="percentStacked"/>${series("A", ["x"], [1])}</c:areaChart>`;
    for (const [plot, note] of [
      [combo, "chart-unsupported: barChart+lineChart becomes an image slot"],
      [radar, "chart-unsupported: radarChart becomes an image slot"],
      [percentArea, "chart-unsupported: areaChart (stacking) becomes an image slot"]
    ] as const) {
      const { html, notes } = await convert(chartDeck(chartPart(plot)));
      expect(probe(html, "Revenue").attrs).toContain("data-image-slot");
      expect(notes).toEqual([note]);
    }
  });
});

describe("convertSlideToHtml: chart drawings", () => {
  const deck = (plot: string, extra = ""): DeckSpec => ({
    layouts: [{ name: "L" }],
    parts: { "ppt/charts/chart1.xml": chartPart(plot, extra) },
    slides: [
      {
        layout: 1,
        rels: [["rId5", "chart", "../charts/chart1.xml"]],
        shapes: frame(
          "Figure",
          { x: 0, y: 0, cx: 6_350_000, cy: 3_175_000 },
          CHART_URI,
          '<c:chart r:id="rId5"/>'
        )
      }
    ]
  });

  it("sizes the drawing to the frame and draws no gridlines the chart does not have", async () => {
    const plot = `<c:lineChart><c:grouping val="standard"/>${series("Trend", ["a", "b", "c"], [10, 30, 20])}</c:lineChart><c:valAx><c:scaling><c:min val="0"/></c:scaling></c:valAx>`;
    const { html } = await convert(deck(plot));
    const figure = probe(html, "Figure").inner;
    expect(figure).toContain('viewBox="0 0 1000 500"');
    expect(figure).toContain("<polyline");
    expect(figure).not.toContain('stroke="currentColor" stroke-opacity="0.14"');
  });

  it("draws gridlines in Office's grey when the axis has them without a color, and a pie with its slice colors", async () => {
    const grid = `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>${series("A", ["x", "y"], [1, 2])}</c:barChart><c:valAx><c:majorGridlines/></c:valAx>`;
    expect(probe((await convert(deck(grid))).html, "Figure").inner).toContain('stroke="#d9d9d9"');
    const ring = `<c:doughnutChart>${series("Share", ["a", "b"], [60, 40]).replace("<c:cat>", '<c:dPt><c:idx val="1"/><c:spPr><a:solidFill><a:srgbClr val="F2C14E"/></a:solidFill></c:spPr></c:dPt><c:cat>')}</c:doughnutChart>`;
    const out = await convert(deck(ring));
    expect(probe(out.html, "Figure").inner).toContain('fill="#f2c14e"');
    expect(out.notes).toEqual([]);
  });
});
