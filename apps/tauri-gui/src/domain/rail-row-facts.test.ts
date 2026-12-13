import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { railRowFacts, type RailRowFacts, type RailRowFactsInput } from "./rail-row-facts.js";

interface FactsCase extends RailRowFactsInput {
  name: string;
  expect: RailRowFacts;
}

const contract = JSON.parse(
  readFileSync(new URL("../../../../contracts/rail-row-facts.json", import.meta.url), "utf8")
) as { maxPrograms: number; cases: FactsCase[] };

describe("contracts/rail-row-facts.json", () => {
  for (const entry of contract.cases) {
    it(entry.name, () => {
      const { name: _name, expect: expected, ...input } = entry;
      expect(railRowFacts(input)).toEqual(expected);
    });
  }
});

describe("railRowFacts words", () => {
  it("matches programs as whole words in any script", () => {
    const facts = railRowFacts({
      title: "Führt über-prüfer aus",
      programs: ["über-prüfer", "über"],
      running: false,
      failed: false,
      merged: false
    });
    expect(facts.programs).toEqual(["über"]);
  });
});
