import { describe, expect, it } from "vitest";

import { formatToon, padToonRows } from "../presentation/formatters/toon-formatters.js";
import { deriveStepDetail } from "./display-detail.js";

const ROWS = [
  { title: "Raised beds", url: "https://garden.example/beds", snippet: "Layouts.", source: "web" },
  { title: "Compost", url: "https://garden.example/compost", snippet: "Heaps.", source: "web" }
];

const derive = (output: string) =>
  deriveStepDetail({ toolName: "web_search", output, args: { query: "beds" }, failed: false });

const summary = (output: string) =>
  derive(output)?.list?.records.map((record) => [record.title, record.url]);

describe("web_search detail", () => {
  it("lists a JSON array of rows as links with their site", () => {
    const detail = derive(JSON.stringify(ROWS));
    expect(detail?.list?.records[0]).toEqual({
      title: "Raised beds",
      url: "https://garden.example/beds",
      site: "garden.example"
    });
    expect(detail?.output).toBeUndefined();
    expect(detail?.list?.moreLabel).toBeUndefined();
  });

  it("reads a results envelope and a TOON table", () => {
    const expected = [
      ["Raised beds", "https://garden.example/beds"],
      ["Compost", "https://garden.example/compost"]
    ];
    expect(summary(JSON.stringify({ success: true, results: ROWS }))).toEqual(expected);
    expect(summary(formatToon(padToonRows(ROWS)))).toEqual(expected);
  });

  it("reads every section of a fan-out, whatever each section's shape", () => {
    const body = [
      '=== Results for query 1: "beds" ===',
      JSON.stringify([ROWS[0]!]),
      "",
      '=== Results for query 2: "compost" ===',
      formatToon(padToonRows([ROWS[1]!])),
      "",
      '=== Results for query 3: "soil" ===',
      "Error: search failed"
    ].join("\n");
    expect(summary(body)).toEqual([
      ["Raised beds", "https://garden.example/beds"],
      ["Compost", "https://garden.example/compost"]
    ]);
  });

  it("names the hits beyond the cap", () => {
    const many = Array.from({ length: 15 }, (_, i) => ({
      title: `Page ${i}`,
      url: `https://garden.example/${i}`
    }));
    const list = derive(JSON.stringify(many))?.list;
    expect(list?.records).toHaveLength(12);
    expect(list?.moreLabelPhrase).toEqual({ key: "collapse.more", args: { count: 3 } });
  });

  it("titles a row without a title by its URL, once", () => {
    expect(derive(JSON.stringify([{ url: "https://garden.example/a" }]))?.list?.records).toEqual([
      { title: "https://garden.example/a" }
    ]);
  });

  it("gives a shape it cannot read no body", () => {
    expect(derive("No results found.")).toBeUndefined();
    expect(derive(JSON.stringify({ success: true, results: [] }))).toBeUndefined();
    expect(derive("Error: search failed")).toBeUndefined();
  });
});
