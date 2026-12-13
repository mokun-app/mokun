import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { editPermissionSettingsRule } from "./permission-settings-writer.js";
import { loadPermissionSettings } from "./permission-settings.js";

async function setup() {
  const home = await makeTempDir("mokun-perm-writer-home-");
  const configDir = await makeTempDir("mokun-perm-writer-config-");
  const workspaceRoot = await makeTempDir("mokun-perm-writer-ws-");
  const location = {
    configDir,
    workspaceRoot,
    homeDir: home,
    managedPath: path.join(home, "managed.json")
  };
  return { location, configDir, workspaceRoot };
}

describe("editPermissionSettingsRule", () => {
  it("adds a parsed rule to the user file, keeping other keys, and the loader sees it", async () => {
    const { location, configDir } = await setup();
    const userFile = path.join(configDir, "permissions.json");
    await writeFile(
      userFile,
      JSON.stringify({ note: "keep", permissions: { defaultMode: "ask", deny: ["Read(./.env)"] } })
    );
    const result = editPermissionSettingsRule(location, {
      op: "add",
      layer: "user",
      decision: "allow",
      rule: " Bash(npm test:*) "
    });
    expect(result).toEqual({ changed: true, path: userFile });
    const written = JSON.parse(await readFile(userFile, "utf8"));
    expect(written).toEqual({
      note: "keep",
      permissions: { defaultMode: "ask", deny: ["Read(./.env)"], allow: ["Bash(npm test:*)"] }
    });
    expect(
      loadPermissionSettings(location).rules.map((rule) => `${rule.decision}:${rule.raw}`)
    ).toContain("allow:Bash(npm test:*)");
    // Adding it again is a no-op.
    expect(
      editPermissionSettingsRule(location, {
        op: "add",
        layer: "user",
        decision: "allow",
        rule: "Bash(npm test:*)"
      }).changed
    ).toBe(false);
  });

  it("removes a rule from the project-local file", async () => {
    const { location, workspaceRoot } = await setup();
    const localFile = path.join(workspaceRoot, ".mokun", "permissions.local.json");
    editPermissionSettingsRule(location, {
      op: "add",
      layer: "local",
      decision: "deny",
      rule: "Bash(rm:*)"
    });
    expect(JSON.parse(await readFile(localFile, "utf8")).permissions.deny).toEqual(["Bash(rm:*)"]);
    const removed = editPermissionSettingsRule(location, {
      op: "remove",
      layer: "local",
      decision: "deny",
      rule: "Bash(rm:*)"
    });
    expect(removed.changed).toBe(true);
    expect(JSON.parse(await readFile(localFile, "utf8")).permissions.deny).toEqual([]);
  });

  it("refuses an allow rule where allows are ignored instead of writing a dead rule", async () => {
    const { location, workspaceRoot } = await setup();
    expect(() =>
      editPermissionSettingsRule(location, {
        op: "add",
        layer: "local",
        decision: "allow",
        rule: "Bash"
      })
    ).toThrow(/ignored/);
    await expect(
      readFile(path.join(workspaceRoot, ".mokun", "permissions.local.json"), "utf8")
    ).rejects.toThrow();
  });

  it.each(["managed", "project", "claude-import", "session"])(
    "never writes the %s layer",
    async (layer) => {
      const { location } = await setup();
      expect(() =>
        editPermissionSettingsRule(location, { op: "add", layer, decision: "deny", rule: "Bash" })
      ).toThrow(/only in your user settings/);
    }
  );

  it("rejects unparsable rules and unknown kinds with a message", async () => {
    const { location } = await setup();
    expect(() =>
      editPermissionSettingsRule(location, {
        op: "add",
        layer: "user",
        decision: "deny",
        rule: "Bash("
      })
    ).toThrow(/Not a valid permission rule/);
    expect(() =>
      editPermissionSettingsRule(location, {
        op: "add",
        layer: "user",
        decision: "maybe",
        rule: "Bash"
      })
    ).toThrow(/allow, ask or deny/);
  });

  it("refuses to overwrite a file that is not valid JSON", async () => {
    const { location, configDir } = await setup();
    await mkdir(configDir, { recursive: true });
    await writeFile(path.join(configDir, "permissions.json"), "{ broken");
    expect(() =>
      editPermissionSettingsRule(location, {
        op: "add",
        layer: "user",
        decision: "deny",
        rule: "Bash"
      })
    ).toThrow(/not valid JSON/);
  });
});
