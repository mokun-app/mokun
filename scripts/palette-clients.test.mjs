import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, loadContract } from "./design/generate-palette.mjs";

const read = (rel) => readFileSync(path.join(REPO_ROOT, rel), "utf8");
const capitalize = (name) => name.charAt(0).toUpperCase() + name.slice(1);

describe("palette readers in the Swift clients", () => {
  it("names every colorset in the Mac accessor enum and only contract roles in the Companion", () => {
    const contract = loadContract();
    const roles = Object.keys(contract.roles.light);
    const fixed = [
      ...Object.keys(contract.tints.light).map((name) => `tint${capitalize(name)}`),
      ...Object.keys(contract.syntax.light).map((name) => `syntax${capitalize(name)}`)
    ];
    const mac = read("packages/swift-gui/Mokun/App/MokunTheme.swift");
    const enumBody = /enum MokunPaletteRole[^{]*\{([\s\S]*?)\n\}/.exec(mac)?.[1] ?? "";
    const macRoles = [...enumBody.matchAll(/case (\w+)/g)].map((m) => m[1]);
    expect(macRoles.sort()).toEqual([...roles, ...fixed].sort());
    const companion = read("packages/ios-gui/MokunCompanion/CompanionTheme.swift");
    const used = [...companion.matchAll(/palette\("(\w+)"\)/g)].map((m) => m[1]);
    expect(used.length).toBeGreaterThan(10);
    for (const role of used) expect(roles, `Companion role ${role}`).toContain(role);
  });

  it("keeps the hand-written light/dark color tables out of the Mac theme", () => {
    const mac = read("packages/swift-gui/Mokun/App/MokunTheme.swift");
    expect(mac).not.toMatch(/static let (?:tint|syntax)\w+ = dynamic/);
    expect(mac).not.toContain("func dynamicColor");
  });
});
