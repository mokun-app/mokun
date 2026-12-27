import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { uiText } from "../i18n/ui-text.js";
import { designImportStatus } from "./design-import-progress.js";

const contract = JSON.parse(
  readFileSync(new URL("../../../../contracts/design-import-phases.json", import.meta.url), "utf8")
) as { phases: string[] };

describe("contracts/design-import-phases.json", () => {
  it("words every phase the runtime reports", () => {
    const generic = uiText("design.picker.importing");
    const lines = contract.phases.map((phase) => designImportStatus({ phase }));
    for (const line of lines) {
      expect(line).not.toBe(generic);
      expect(line).not.toContain("designImport.");
    }
    expect(new Set(lines).size).toBe(contract.phases.length);
  });

  it("reads a phase it does not know as the generic line", () => {
    expect(designImportStatus({ phase: "polishing" })).toBe(uiText("design.picker.importing"));
  });
});
