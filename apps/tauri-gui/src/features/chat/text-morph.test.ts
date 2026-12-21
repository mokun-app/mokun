import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { splitTextMorph } from "./text-morph.js";

// `contracts/text-morph.json` is the cross-client table: MokunGUIKit asserts the same cases.
interface MorphCase {
  name: string;
  old: string;
  new: string;
  keep: boolean;
  prefix: string;
  leaving: string;
  entering: string;
  suffix: string;
}

const contract = JSON.parse(
  readFileSync(new URL("../../../../../contracts/text-morph.json", import.meta.url), "utf8")
) as { cases: MorphCase[] };

describe("contracts/text-morph.json", () => {
  it("has cases", () => {
    expect(contract.cases.length).toBeGreaterThan(0);
  });

  it.each(contract.cases)("$name", (item) => {
    const split = splitTextMorph(item.old, item.new, item.keep);
    expect(split).toEqual({
      prefix: item.prefix,
      leaving: item.leaving,
      entering: item.entering,
      suffix: item.suffix
    });
    expect(split.prefix + split.leaving + split.suffix).toBe(item.old);
    expect(split.prefix + split.entering + split.suffix).toBe(item.new);
  });
});
