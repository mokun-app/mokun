import { describe, expect, it } from "vitest";

import { deriveModelAdaptivity, resolveRequestIntentTracing } from "./model-adaptivity.js";

describe("resolveRequestIntentTracing", () => {
  it("drops the intent field when template thinking plans before the call", () => {
    const fragile = deriveModelAdaptivity("fragile");
    expect(fragile.intentTracing).toBe("on");
    expect(resolveRequestIntentTracing(fragile, false)).toBe("on");
    expect(resolveRequestIntentTracing(fragile, true)).toBe("off");
    expect(resolveRequestIntentTracing(deriveModelAdaptivity("capable"), false)).toBe("off");
  });
});
