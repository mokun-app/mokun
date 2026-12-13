import { describe, expect, it } from "vitest";
import {
  findHits,
  joinSegments,
  type FindPiece,
  type FindSegment
} from "./browser-pane-find-text.js";

const seg = (text: string, breakBefore = false, collapse = true): FindSegment => ({
  text,
  collapse,
  breakBefore
});

/** The text each hit covers, read back from the segments through its pieces. */
function covered(segments: FindSegment[], hits: FindPiece[][]): string[] {
  return hits.map((pieces) =>
    pieces.map(([node, start, end]) => segments[node]!.text.slice(start, end)).join("|")
  );
}

describe("findHits", () => {
  it("finds every non-overlapping hit per text node, case-insensitively", () => {
    const segments = [seg("Aaa and aaa", true), seg("none", true), seg("AAAA", true)];
    expect(findHits(segments, "AA", 100)).toEqual([
      [[0, 0, 2]],
      [[0, 8, 10]],
      [[2, 0, 2]],
      [[2, 2, 4]]
    ]);
  });

  it("finds a phrase split by inline markup and reports one piece per node", () => {
    const segments = [seg("Pay the "), seg("total"), seg(" amount now")];
    const hits = findHits(segments, "the TOTAL amount", 10);
    expect(covered(segments, hits)).toEqual(["the |total| amount"]);
  });

  it("does not join unrelated blocks", () => {
    const segments = [seg("end of one"), seg("start of two", true)];
    expect(findHits(segments, "one start", 10)).toEqual([]);
    expect(findHits(segments, "one", 10)).toHaveLength(1);
  });

  it("collapses source white space across nodes and keeps preformatted text exact", () => {
    const segments = [seg("Hello\n   "), seg("  world")];
    expect(covered(segments, findHits(segments, "hello world", 10))).toEqual(["Hello\n|world"]);
    const pre = [seg("a  b", false, false)];
    expect(findHits(pre, "a b", 10)).toEqual([]);
    expect(findHits(pre, "a  b", 10)).toHaveLength(1);
  });

  it("maps a hit in folded text back to the raw text when folding changes lengths", () => {
    const raw = "Maße der Straße";
    expect(covered([seg(raw)], findHits([seg(raw)], "strasse", 10))).toEqual(["Straße"]);
    // The hit ends inside the folded `ss` of ß and still covers the whole letter.
    expect(covered([seg(raw)], findHits([seg(raw)], "stras", 10))).toEqual(["Straß"]);
    const accents = "Crème brûlée";
    expect(covered([seg(accents)], findHits([seg(accents)], "BRULEE", 10))).toEqual(["brûlée"]);
  });

  it("keeps the offsets right when folding changes the length in an earlier node", () => {
    const segments = [seg("Grüße aus Straße "), seg("und "), seg("Maße"), seg("n")];
    expect(covered(segments, findHits(segments, "strasse und massen", 10))).toEqual([
      "Straße |und |Maße|n"
    ]);
    expect(findHits(segments, "massen", 10)).toEqual([
      [
        [2, 0, 4],
        [3, 0, 1]
      ]
    ]);
  });

  it("matches unspaced scripts and stops at the limit", () => {
    expect(findHits([seg("今日は東京の天気")], "東京", 10)).toEqual([[[0, 3, 5]]]);
    expect(findHits([seg("aaaa"), seg("aaaa", true)], "a", 3)).toHaveLength(3);
    expect(findHits([seg("abc")], "  ", 10)).toEqual([]);
  });
});

describe("joinSegments", () => {
  it("drops leading and doubled white space and separates blocks with one line break", () => {
    const joined = joinSegments([seg("  a "), seg(" b", false), seg("\n c", true), seg("d", true)]);
    expect(joined.text).toBe("a b\nc\nd");
  });
});
