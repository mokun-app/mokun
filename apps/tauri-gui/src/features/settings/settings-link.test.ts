import { describe, expect, it } from "vitest";
import { settingsPaneOfLink, settingsPaneToOpen } from "./settings-link.js";

describe("settings links", () => {
  it("reads the pane of a mokun://settings link and nothing else", () => {
    expect(settingsPaneOfLink("mokun://settings/providers")).toBe("providers");
    expect(settingsPaneOfLink(" mokun://settings/activeTools/ ")).toBe("activeTools");
    for (const href of [
      "mokun://settings",
      "mokun://settings/a/b",
      "mokun://settings/../x",
      "mokun://agent/run?name=a",
      "https://example.com/settings/providers",
      42
    ]) {
      expect(settingsPaneOfLink(href)).toBeNull();
    }
  });

  it("opens an unknown pane at the first one", () => {
    expect(settingsPaneToOpen("backup")).toBe("backup");
    expect(settingsPaneToOpen("nowhere")).toBe("general");
  });
});
