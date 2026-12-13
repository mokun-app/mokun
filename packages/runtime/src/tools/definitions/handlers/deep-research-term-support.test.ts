import { describe, expect, it } from "vitest";

import { RunTermCorpus, unseenWordsIn } from "./deep-research-term-support.js";

describe("RunTermCorpus", () => {
  it("reports topic words the run searched for and never found, in their spelling", () => {
    const corpus = new RunTermCorpus();
    corpus.addSearchResults([
      [{ title: "Harbour ferries of Lindholm", snippet: "Winter timetable" }]
    ]);
    corpus.add("The Lindholm ferry runs hourly; the operator Nordkai sells day passes.");
    const queries = ["Lindholm ferries Zarvo", "Nordkai timetable"];
    expect(corpus.unseenWords("Lindholm ferries Zarvo timetable Nordkai Zarvo", queries)).toEqual([
      "Zarvo"
    ]);
  });

  it("leaves a topic word alone that no query searched for (a translation, a framing word)", () => {
    const corpus = new RunTermCorpus();
    corpus.add("MacBook battery capacity: 53.8 Wh.");
    expect(corpus.unseenWords("Akkukapazität MacBook", ["MacBook battery capacity"])).toEqual([]);
  });

  it("segments any script and matches case-insensitively", () => {
    const corpus = new RunTermCorpus();
    corpus.add("Die Fähre nach Lindholm fährt stündlich. 港のフェリーは毎時出発します。");
    expect(corpus.unseenWords("FÄHRE lindholm Zarvo", ["fähre Lindholm zarvo"])).toEqual(["Zarvo"]);
    expect(corpus.unseenWords("フェリー", ["フェリー"])).toEqual([]);
  });

  it("names the unseen words a claim uses", () => {
    expect(unseenWordsIn("Zarvo runs the winter ferry", ["zarvo", "Quell"])).toEqual(["zarvo"]);
    expect(unseenWordsIn("anything", [])).toEqual([]);
  });
});
