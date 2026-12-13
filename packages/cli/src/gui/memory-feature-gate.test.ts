import { describe, expect, it } from "vitest";

import { resolveMemoryFeatureEnabled } from "./memory-feature-gate.js";

describe("resolveMemoryFeatureEnabled", () => {
  it("keeps memory on in projects and code workspaces whatever the opt-in says", () => {
    for (const chatSpaceMemoryEnabled of [true, false, undefined]) {
      const settings = { chatSpaceMemoryEnabled };
      expect(
        resolveMemoryFeatureEnabled({
          isChatMode: true,
          genericChatSpace: false,
          designProject: false,
          settings
        })
      ).toBe(true);
      expect(
        resolveMemoryFeatureEnabled({
          isChatMode: false,
          genericChatSpace: false,
          designProject: false,
          settings
        })
      ).toBe(true);
    }
  });

  it("turns memory on in the general Mokun Chat space only after the opt-in", () => {
    const at = (chatSpaceMemoryEnabled: boolean | undefined) =>
      resolveMemoryFeatureEnabled({
        isChatMode: true,
        genericChatSpace: true,
        designProject: false,
        settings: { chatSpaceMemoryEnabled }
      });
    expect(at(undefined)).toBe(false);
    expect(at(false)).toBe(false);
    expect(at(true)).toBe(true);
  });

  it("keeps memory off in a design project whatever the opt-in says", () => {
    for (const chatSpaceMemoryEnabled of [true, false, undefined]) {
      const settings = { chatSpaceMemoryEnabled };
      for (const genericChatSpace of [true, false]) {
        expect(
          resolveMemoryFeatureEnabled({
            isChatMode: true,
            genericChatSpace,
            designProject: true,
            settings
          })
        ).toBe(false);
      }
    }
  });
});
