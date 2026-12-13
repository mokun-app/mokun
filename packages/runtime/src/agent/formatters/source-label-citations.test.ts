import { describe, expect, it } from "vitest";

import { resolveSourceLabelMarkers } from "./source-label-citations.js";

describe("resolveSourceLabelMarkers", () => {
  const turn = [
    { url: "https://search.test/1" },
    { url: "https://dr.test/a", label: "S1" },
    { url: "https://dr.test/b", label: "S2" },
    { url: "https://search.test/1", label: "S3" }
  ];

  it("maps tool-local labels onto the turn-wide numbers", () => {
    expect(resolveSourceLabelMarkers("Fact [S1]. Other[S2, S3].", turn)).toBe(
      "Fact [2]. Other[3][1]."
    );
  });

  it("leaves unknown labels, links and code untouched", () => {
    const text = "See [S9], [S1](https://x) and `[S1]`\n```\n[S2]\n```";
    expect(resolveSourceLabelMarkers(text, turn)).toBe(text);
  });

  it("lets the latest producer of a label win", () => {
    const twoRuns = [
      { url: "https://run1.test/a", label: "S1" },
      { url: "https://run2.test/a", label: "S1" }
    ];
    expect(resolveSourceLabelMarkers("x [S1]", twoRuns)).toBe("x [2]");
  });

  it("is a no-op without labeled sources", () => {
    expect(resolveSourceLabelMarkers("x [S1]", [{ url: "https://a.test" }])).toBe("x [S1]");
  });

  it("reads a bare number as the label of the turn's labeled list", () => {
    expect(resolveSourceLabelMarkers("Fact [1][2]. Table | 30 % [3] |", turn)).toBe(
      "Fact [2][3]. Table | 30 % [1] |"
    );
  });

  it("leaves bare numbers that are no citation alone", () => {
    const text = "Item x[1], [[2]], [1](https://x), [9] and\n[2]: https://ref.test";
    expect(resolveSourceLabelMarkers(text, turn)).toBe(text);
    expect(resolveSourceLabelMarkers("x [1]", [{ url: "https://a.test" }])).toBe("x [1]");
  });
});

describe("inline links to a page of the turn", () => {
  const turn = [
    { url: "https://werkstatt.test/preise/" },
    { url: "https://ratgeber.test/artikel?id=7" }
  ];

  it("become the page's turn-wide number, keeping the link text", () => {
    expect(
      resolveSourceLabelMarkers(
        "Ein Service kostet 89 € ([Preisliste](https://werkstatt.test/preise)), laut [Ratgeber](https://ratgeber.test/artikel?id=7#abschnitt).",
        turn
      )
    ).toBe("Ein Service kostet 89 € (Preisliste [1]), laut Ratgeber [2].");
  });

  it("leave links to other pages, images and code alone", () => {
    const text =
      "[Andere Seite](https://anders.test/x), ![Logo](https://werkstatt.test/preise) and `[Preise](https://werkstatt.test/preise)`";
    expect(resolveSourceLabelMarkers(text, turn)).toBe(text);
  });

  it("number a linked page like its label when both cite it", () => {
    const labeled = [{ url: "https://dr.test/a", label: "S1" }, ...turn];
    expect(
      resolveSourceLabelMarkers(
        "A [S1], B [Ratgeber](https://ratgeber.test/artikel?id=7).",
        labeled
      )
    ).toBe("A [1], B Ratgeber [3].");
  });
});
