import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import { PermissionRuleFloor, type PermissionRuleLocation } from "./permission-rule-floor.js";
import { loadPermissionSettings } from "./permission-settings.js";

const SHARED = path.join(".mokun", "permissions.json");
const DENY = { decision: "deny", raw: "Bash(rm:*)", source: "project" };

async function location(): Promise<PermissionRuleLocation> {
  return {
    configDir: await makeTempDir("mokun-perm-floor-config-"),
    workspaceRoot: await makeTempDir("mokun-perm-floor-ws-")
  };
}

async function put(file: string, deny: string[]): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify({ permissions: { deny } }), "utf8");
}

/** What one runtime's floor holds in force after reading the files. */
function inForce(floor: PermissionRuleFloor, at: PermissionRuleLocation): string[] {
  const loaded = loadPermissionSettings({
    ...at,
    homeDir: at.configDir,
    managedPath: path.join(at.configDir, "none.json")
  });
  return floor
    .apply(at, loaded.rules)
    .map((rule) => `${rule.source} ${rule.raw}${rule.kept ? " kept" : ""}`);
}

describe("two runtimes over one record", () => {
  it("lets go of a kept rule the other one removed", async () => {
    const at = await location();
    const file = path.join(at.workspaceRoot, SHARED);
    const first = new PermissionRuleFloor();
    const second = new PermissionRuleFloor();
    await put(file, ["Bash(rm:*)"]);
    inForce(first, at);
    inForce(second, at);
    await put(file, []);
    expect(inForce(second, at)).toEqual(["project Bash(rm:*) kept"]);

    first.release(at, DENY);
    expect(inForce(second, at)).toEqual([]);
    expect(inForce(new PermissionRuleFloor(), at)).toEqual([]);
  });

  it("holds the rule again once a file carries it again", async () => {
    const at = await location();
    const file = path.join(at.workspaceRoot, SHARED);
    const first = new PermissionRuleFloor();
    const second = new PermissionRuleFloor();
    await put(file, ["Bash(rm:*)"]);
    inForce(first, at);
    await put(file, []);
    first.release(at, DENY);
    inForce(second, at);

    await put(file, ["Bash(rm:*)"]);
    inForce(second, at);
    await put(file, []);
    expect(inForce(second, at)).toEqual(["project Bash(rm:*) kept"]);
    expect(inForce(new PermissionRuleFloor(), at)).toEqual(["project Bash(rm:*) kept"]);
  });

  it("carries the removal of a user rule to every project", async () => {
    const at = await location();
    const elsewhere = { ...(await location()), configDir: at.configDir };
    const file = path.join(at.configDir, "permissions.json");
    const first = new PermissionRuleFloor();
    const second = new PermissionRuleFloor();
    await put(file, ["Bash(curl:*)"]);
    inForce(first, at);
    inForce(second, elsewhere);
    await put(file, []);
    first.release(at, { decision: "deny", raw: "Bash(curl:*)", source: "user" });
    expect(inForce(second, elsewhere)).toEqual([]);
  });
});
