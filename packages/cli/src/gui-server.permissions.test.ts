import { describe, expect, it } from "vitest";
import { defaultSettings } from "@mokun/runtime";

import {
  isShellCommandAllowed,
  loadGlobalAllowedCommands,
  resolveAllowedCommandsForSettingsUpdate,
  saveGlobalAllowedCommands,
  splitShellCommandSegments,
  suggestShellCommandAllowPrefixes
} from "./gui-server.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("shell command permission helpers", () => {
  it("allows common read-only inspection commands by default", () => {
    expect(defaultSettings.allowedCommands).toContain("cat");
    expect(isShellCommandAllowed("cat package.json", defaultSettings.allowedCommands)).toBe(true);
  });

  it("splits compound commands without splitting quoted control operators", () => {
    expect(
      splitShellCommandSegments(
        `cd /tmp/project && node -e "console.log('a && b')" | tee output.txt`
      )
    ).toEqual([`cd /tmp/project`, `node -e "console.log('a && b')"`, `tee output.txt`]);
  });

  it("suggests only the derivable partial prefix, never the blanket subcommand-CLI base", () => {
    expect(
      suggestShellCommandAllowPrefixes(
        `cd /tmp/project && TMPDIR=/private/tmp npx tsx scripts/check.ts`
      )
    ).toEqual(["TMPDIR=/private/tmp npx tsx"]);
  });

  it("allows exact full compound commands and per-segment prefixes", () => {
    const command = `cd /tmp/project && pnpm install --ignore-scripts`;
    expect(isShellCommandAllowed(command, [command])).toBe(true);
    expect(isShellCommandAllowed(command, ["cd", "pnpm"])).toBe(true);
    expect(isShellCommandAllowed(command, ["cd"])).toBe(false);
  });

  it("allows exact raw segments that include leading environment assignments", () => {
    const command = `cd /tmp/project && TMPDIR=/private/tmp npx tsx scripts/check.ts`;
    expect(
      isShellCommandAllowed(command, ["cd", "TMPDIR=/private/tmp npx tsx scripts/check.ts"])
    ).toBe(true);
  });

  it("persists global allowed command prefixes across runtime restarts", async () => {
    const configDir = await makeTempDir("mokun-allowlist-");

    saveGlobalAllowedCommands(configDir, [" npm ", "git", "npm", "", "npx"]);

    expect(loadGlobalAllowedCommands(configDir)).toEqual(["npm", "git", "npx"]);
  });

  it("union-merges allowlist updates so stale GUI snapshots do not drop new prefixes", () => {
    expect(
      resolveAllowedCommandsForSettingsUpdate(["git", "sleep"], ["git", "npm"], false)
    ).toEqual(["git", "sleep", "npm", "cd"]);
  });

  it("rejects commands with nested shell execution even when prefix matches", () => {
    expect(isShellCommandAllowed("cat $(rm -rf /)", ["cat"])).toBe(false);
    expect(isShellCommandAllowed("ls `whoami`", ["ls"])).toBe(false);
  });
});
