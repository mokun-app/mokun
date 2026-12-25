import { describe, expect, it } from "vitest";

import { RELEASE_VERSION } from "../../../contracts/release-version.js";
import { AmbientInputStore } from "../ambient-inputs.js";
import { createAppContextSource, loadAppSourceValue, renderAppBlock } from "./app.js";

describe("app context source", () => {
  it("names the release and the computer as people name it", () => {
    expect(loadAppSourceValue(null, "darwin")).toEqual({
      version: RELEASE_VERSION,
      platform: "macOS",
      helpSkill: false
    });
    expect(loadAppSourceValue([], "win32").platform).toBe("Windows");
    expect(loadAppSourceValue([], "freebsd").platform).toBe("freebsd");
  });

  it("points at the help skill only while the catalog offers it", () => {
    const offered = loadAppSourceValue([{ id: "mokun-help" }, { id: "release-notes" }], "linux");
    expect(renderAppBlock(offered)).toBe(
      `ABOUT THIS APP: This conversation runs in Mokun ${RELEASE_VERSION} on Linux. Mokun is newer than your training data: what you know of other apps does not tell you its settings, menus or features. Before you answer a question about Mokun itself, load the mokun-help skill and answer from it.`
    );
    const without = renderAppBlock(loadAppSourceValue([{ id: "release-notes" }], "linux"));
    expect(without).not.toContain("mokun-help");
    expect(without).toContain("Do not guess a menu path");
  });

  it("states the whole new block when the catalog changes mid-epoch", async () => {
    const store = new AmbientInputStore();
    store.set({ skillCatalog: [{ id: "mokun-help", name: "mokun-help", description: "Manual." }] });
    const source = createAppContextSource(store);
    const before = await source.load();
    store.set({ skillCatalog: [] });
    const after = await source.load();
    if (typeof before !== "object" || typeof after !== "object") throw new Error("unavailable");
    expect(source.renderUpdate(before, after)).toMatch(
      /^App facts updated — this replaces the earlier ABOUT THIS APP block:\nABOUT THIS APP: /
    );
  });
});
