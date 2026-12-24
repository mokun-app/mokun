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

function contractPanes(): Array<{ id: string; group: string }> {
  const contract = JSON.parse(
    readFileSync(path.join(REPO_ROOT, "contracts/settings-panes.json"), "utf8")
  ) as { panes: Array<{ id: string; group: string }> };
  return contract.panes;
}

const SWIFT_CATEGORIES = readFileSync(
  path.join(REPO_ROOT, "packages/swift-gui/Mokun/Views/SettingsCategories.swift"),
  "utf8"
);

/** The `case` names of `enum SettingsCategory`, in declaration order. */
function swiftSettingsCategoryCases(): string[] {
  const body =
    /enum SettingsCategory\b[^{]*\{([\s\S]*?)\n\s*var /.exec(SWIFT_CATEGORIES)?.[1] ?? "";
  return [...body.matchAll(/^\s*case (\w+)\s*$/gm)].map((match) => match[1]!);
}

/** `SettingsCategory.groups`: the sidebar's groups, each a list of cases. */
function swiftSettingsGroups(): string[][] {
  const body =
    /static let groups: \[\[SettingsCategory\]\] = \[([\s\S]*?)\n {4}\]/.exec(
      SWIFT_CATEGORIES
    )?.[1] ?? "";
  return [...body.matchAll(/\[([^\]]*)\]/g)].map((group) =>
    [...group[1]!.matchAll(/\.(\w+)/g)].map((match) => match[1]!)
  );
}

describe("settings panes contract", () => {
  it("lists the Mac SettingsCategory cases in display order", () => {
    expect(swiftSettingsCategoryCases()).toEqual(contractPanes().map((pane) => pane.id));
  });

  it("sets the Mac sidebar's groups apart where the contract does", () => {
    const panes = contractPanes();
    const groups = [...new Set(panes.map((pane) => pane.group))];
    expect(swiftSettingsGroups()).toEqual(
      groups.map((group) => panes.filter((pane) => pane.group === group).map((pane) => pane.id))
    );
  });
});
