import { describe, expect, it } from "vitest";

import { linkedResultsOf } from "./research-search-source.js";

describe("linkedResultsOf", () => {
  it("reads one hit per linked line, a leading bold span as the title", () => {
    const text = [
      "**Lindholm Ferry**  The ferry line between Lindholm and Vesterby…  Article link: https://encyclopedia.example/?curid=101",
      "**Nordkai**  Operator of harbour ferries…  Article link: https://encyclopedia.example/?curid=202"
    ].join("\n");
    expect(linkedResultsOf(text)).toEqual([
      {
        title: "Lindholm Ferry",
        url: "https://encyclopedia.example/?curid=101",
        snippet: "The ferry line between Lindholm and Vesterby… Article link:"
      },
      {
        title: "Nordkai",
        url: "https://encyclopedia.example/?curid=202",
        snippet: "Operator of harbour ferries… Article link:"
      }
    ]);
  });

  it("joins a title line and snippet lines that end with the link line", () => {
    const text =
      "## Winter timetable\nHourly departures from November.\nhttps://ferries.example/winter.\n\nNo link here";
    expect(linkedResultsOf(text)).toEqual([
      {
        title: "Winter timetable",
        url: "https://ferries.example/winter",
        snippet: "Hourly departures from November."
      }
    ]);
  });

  it("returns nothing for an answer without links", () => {
    expect(linkedResultsOf("No results found.")).toEqual([]);
  });
});
