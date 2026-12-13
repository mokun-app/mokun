import { describe, expect, it } from "vitest";
import { catalogSnapshotFields } from "./catalog-snapshot-fields.js";
import { SnapshotIdentityCache } from "./state-snapshot-cache.js";

describe("catalogSnapshotFields", () => {
  it("carries the model choices from the host getter, [] without one", () => {
    const choices = [{ provider: "openrouter", providerLabel: "OpenRouter", model: "vendor/m" }];
    expect(
      catalogSnapshotFields({ getModelChoices: () => choices }, new SnapshotIdentityCache())
        .modelChoices
    ).toEqual(choices);
    expect(catalogSnapshotFields({}, new SnapshotIdentityCache()).modelChoices).toEqual([]);
  });
});
