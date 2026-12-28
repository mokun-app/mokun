import { stripVTControlCharacters } from "node:util";

import { describe, expect, it } from "vitest";

import { factLabel, facts, factsOr } from "./facts.js";

const plain = (value: unknown, width = 60) => facts(value, width).map(stripVTControlCharacters);

describe("facts", () => {
  it("reads identifiers as words and leaves paths alone", () => {
    expect(factLabel("lastUsedAt")).toBe("Last used at");
    expect(factLabel("baseURL")).toBe("Base URL");
    expect(factLabel("read_only")).toBe("Read only");
    expect(factLabel("src/quay.ts")).toBe("src/quay.ts");
  });

  it("lists values, lists and nested parts, and leaves empty ones out", () => {
    const answer = {
      success: true,
      enabled: false,
      folders: ["quay", "pier"],
      note: "",
      limits: { hosts: 2, extra: null }
    };
    expect(plain(answer)).toEqual(["Enabled: no", "Folders: quay, pier", "Limits", "  Hosts: 2"]);
  });

  it("keeps every line inside the width", () => {
    const lines = plain({ nested: { text: "a long line about a quay ".repeat(5) } }, 24);
    expect(lines.every((line) => line.length <= 24)).toBe(true);
  });

  it("says so when there is nothing", () => {
    expect(factsOr("No hooks", { success: true, hooks: [] })(40)).toEqual(["No hooks"]);
  });
});
