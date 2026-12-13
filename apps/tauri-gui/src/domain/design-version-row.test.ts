import { describe, expect, it } from "vitest";
import { designVersionLead } from "./design-version-row.js";

describe("designVersionLead", () => {
  it("names Mokun's change by the sentence that asked for it", () => {
    expect(designVersionLead({ label: "make the title bolder", by: "mokun", kind: "run" })).toBe(
      "Mokun · make the title bolder"
    );
  });

  it("words the user's own changes from their kind, never from the runtime's English label", () => {
    const lead = (kind: string) => designVersionLead({ label: "Edit", by: "user", kind });
    expect(lead("edit")).toBe("You · Edit");
    expect(lead("tweak")).toBe("You · Controls");
    expect(lead("restore")).toBe("You · Restored a version");
    expect(lead("copy")).toBe("You · Copy");
  });

  it("leaves a row to its plain line when the runtime did not say, or said a kind this client does not know", () => {
    expect(designVersionLead({ label: "x" })).toBeNull();
    expect(designVersionLead({ label: "x", by: "user" })).toBeNull();
    expect(designVersionLead({ label: "x", by: "user", kind: "run" })).toBeNull();
  });
});
