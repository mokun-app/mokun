import { describe, expect, it } from "vitest";

import { settle, testHost } from "../test-support/host.js";
import { commands } from "./index.js";

describe("/settings", () => {
  it("patches the one key that was switched, also to false", async () => {
    const host = testHost({ getSettings: { themeId: "system", skillsEnabled: true } });
    await commands()
      .find((entry) => entry.name === "settings")!
      .run(host.app, "");
    await host.pick("skillsEnabled");
    await settle();
    expect(host.calls.at(-1)).toEqual(["patchSettings", { patch: { skillsEnabled: false } }]);
  });
});
