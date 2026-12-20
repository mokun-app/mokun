import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SETTINGS_NAV } from "./settings-categories.js";

const contract = JSON.parse(
  readFileSync(
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../../../../../contracts/settings-panes.json"
    ),
    "utf8"
  )
) as { panes: Array<{ id: string }> };

describe("settings panes contract", () => {
  it("offers the panes of contracts/settings-panes.json in display order", () => {
    expect(SETTINGS_NAV.map((entry) => entry.id)).toEqual(contract.panes.map((pane) => pane.id));
  });
});
