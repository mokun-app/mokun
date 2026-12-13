import { describe, expect, it } from "vitest";
import { CUSTOMIZE_SCHEMA_PANES } from "./customize-schema.js";
import { conditionsHold, type SettingsItem } from "./settings-schema.js";

function shellItems(): readonly SettingsItem[] {
  const pane = CUSTOMIZE_SCHEMA_PANES.find((entry) => entry.id === "security");
  const card = pane?.cards.find((entry) => "id" in entry && entry.id === "shell-commands");
  return card && "items" in card ? card.items : [];
}

function visibleOn(platform: string): SettingsItem[] {
  return shellItems().filter(
    (item) =>
      !("visibleWhen" in item) ||
      conditionsHold(item.visibleWhen, { shellOsSandboxMode: "off" }, { platform })
  );
}

describe("shell card per platform", () => {
  it("names only the current platform's sandbox", () => {
    const notes = (platform: string): string[] =>
      visibleOn(platform).flatMap((item) =>
        "type" in item && item.type === "note" && /boundary/.test(item.text) ? [item.text] : []
      );
    expect(notes("windows")).toEqual([expect.stringContaining("A Windows boundary")]);
    expect(notes("linux")).toEqual([expect.stringContaining("A Linux boundary")]);
    expect(notes("macos")).toEqual([expect.stringContaining("A macOS boundary")]);
  });

  it("offers the local servers toggle only where the sandbox profile has that rule", () => {
    const has = (platform: string): boolean =>
      visibleOn(platform).some((item) => "key" in item && item.key === "shellSandboxLocalServers");
    expect(has("macos")).toBe(true);
    expect(has("windows")).toBe(false);
    expect(has("linux")).toBe(false);
  });
});
