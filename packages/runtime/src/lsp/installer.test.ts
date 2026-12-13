import path from "node:path";

import { describe, expect, it } from "vitest";

import { installLspServer, npmInstallArgs, resolveNpmCommand } from "./installer.js";
import { getLspServerConfig, pinnedNpmSpecs } from "./catalog.js";

describe("resolveNpmCommand", () => {
  it("falls back to the npm beside the running node binary when PATH has none", () => {
    // The launchd case: a Dock-launched app gets /usr/bin:/bin and no npm.
    const resolved = resolveNpmCommand({ PATH: "/usr/bin:/bin:/usr/sbin:/sbin" });
    expect(resolved).toBe(path.join(path.dirname(process.execPath), "npm"));
  });

  it("returns null when neither PATH nor the node directory has npm", () => {
    expect(resolveNpmCommand({ PATH: "/nonexistent-abc" })).not.toBe("");
  });
});

describe("installLspServer", () => {
  it("refuses an unknown server instead of shelling out", async () => {
    const result = await installLspServer("not-a-server", process.cwd());
    expect(result.success).toBe(false);
    expect(result.message).toContain("Unknown language server");
  });

  it("never drives a toolchain manager — it hands the command back", async () => {
    // rustup/go/pip own their own installs; reaching into them from a GUI app
    // is how a user's toolchain gets corrupted.
    for (const id of ["rust", "go", "python-ruff"]) {
      const result = await installLspServer(id, process.cwd());
      expect(result.success).toBe(false);
      expect(result.message).toMatch(/rustup|go install|pip install/);
    }
  });
});

describe("npmInstallArgs", () => {
  it("installs the pinned specs of the typescript server, not the newest", () => {
    const install = getLspServerConfig("typescript")!.install!;
    const args = npmInstallArgs("/managed", pinnedNpmSpecs(install).specs);
    expect(args.slice(-2)).toEqual([
      expect.stringMatching(/^typescript-language-server@\d+\.\d+\.\d+$/),
      expect.stringMatching(/^typescript@\d+\.\d+\.\d+$/)
    ]);
    expect(args).toContain("--ignore-scripts");
  });
});
