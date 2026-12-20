/**
 * The Mac app's Settings panes are the panes of `contracts/settings-panes.json`,
 * in the same order: a `mokun://settings/<id>` link the help skill names must
 * reach a pane (Tauri pins the same in `settings-panes-contract.test.ts`).
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");

function contractPaneIds(): string[] {
  const contract = JSON.parse(
    readFileSync(path.join(REPO_ROOT, "contracts/settings-panes.json"), "utf8")
  ) as { panes: Array<{ id: string }> };
  return contract.panes.map((pane) => pane.id);
}

/** The `case` names of `enum SettingsCategory`, in declaration order. */
function swiftSettingsCategoryCases(): string[] {
  const source = readFileSync(
    path.join(REPO_ROOT, "packages/swift-gui/Mokun/Views/SettingsCategories.swift"),
    "utf8"
  );
  const body = /enum SettingsCategory\b[^{]*\{([\s\S]*?)\n\s*var /.exec(source)?.[1] ?? "";
  return [...body.matchAll(/^\s*case (\w+)\s*$/gm)].map((match) => match[1]!);
}

describe("settings panes contract", () => {
  it("lists the Mac SettingsCategory cases in display order", () => {
    expect(swiftSettingsCategoryCases()).toEqual(contractPaneIds());
  });
});
