import { describe, expect, it } from "vitest";
import { renderBlockedRefusal } from "../../policy/steering-render.js";
import {
  buildCreateTargetExistsRefusal,
  resolveCreateOnExistingDisposition
} from "./create-on-existing-policy.js";

describe("resolveCreateOnExistingDisposition", () => {
  it("host-upgrades stubs", () => {
    expect(
      resolveCreateOnExistingDisposition({ newContentChars: 0, isStubOrPlaceholder: true })
    ).toEqual({ action: "host_upgrade" });
  });

  it("host-upgrades a create of any size", () => {
    for (const newContentChars of [800, 90_000]) {
      expect(resolveCreateOnExistingDisposition({ newContentChars })).toEqual({
        action: "host_upgrade"
      });
    }
  });

  it("blocks empty create content", () => {
    expect(resolveCreateOnExistingDisposition({ newContentChars: 0 })).toEqual({
      action: "block"
    });
  });
});

describe("buildCreateTargetExistsRefusal", () => {
  it("names read + replace, never a partial create + workspace_append", () => {
    const text = renderBlockedRefusal(buildCreateTargetExistsRefusal("firma.html"));
    expect(text).toContain("[BLOCKED: workspace_create_existing]");
    expect(text).toContain("workspace_replace");
    expect(text).not.toMatch(/overwrite is allowed/);
    expect(text).not.toMatch(/then workspace_append/);
  });
});
