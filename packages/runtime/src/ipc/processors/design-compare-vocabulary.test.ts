import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { COMPARE_PROPERTIES, COMPARE_SUBJECTS } from "./design-compare-differences.js";

const contract = JSON.parse(
  readFileSync(
    new URL("../../../../../contracts/design-compare-vocabulary.json", import.meta.url),
    "utf8"
  )
) as { subjects: string[]; properties: string[] };

describe("contracts/design-compare-vocabulary.json", () => {
  it("lists every subject and property a difference can carry", () => {
    expect(contract.subjects).toEqual(COMPARE_SUBJECTS);
    expect(contract.properties).toEqual(COMPARE_PROPERTIES);
  });
});
