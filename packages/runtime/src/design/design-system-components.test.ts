import { describe, expect, it } from "vitest";

import { componentsByLayout } from "./design-system-components.js";

describe("componentsByLayout", () => {
  it("groups ids by the exact layout name, in catalog order, and skips entries without one", () => {
    expect(
      componentsByLayout([
        { id: "01-a", layout: "Plan  A" },
        { id: "02-b", layout: "Plan A" },
        { id: "03-c", layout: "Plan  A" },
        { id: "04-d", layout: "" }
      ])
    ).toEqual([
      ["Plan  A", ["01-a", "03-c"]],
      ["Plan A", ["02-b"]]
    ]);
  });

  it("is empty for no entries", () => {
    expect(componentsByLayout([])).toEqual([]);
  });
});
