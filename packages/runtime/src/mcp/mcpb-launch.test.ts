import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  mcpbHostDirs,
  mcpbIncompatibility,
  resolveMcpbLaunch,
  resolveMcpbUserValues
} from "./mcpb-launch.js";
import { parseMcpbManifest } from "./mcpb-manifest.js";

const home = path.join(path.sep, "home", "robin");
const dirs = mcpbHostDirs(home);
const installDir = path.join(home, ".mokun", "mcp-bundles", "folder-notes");

const manifest = parseMcpbManifest({
  manifest_version: "0.3",
  name: "folder-notes",
  display_name: "Folder Notes",
  version: "1.4.0",
  description: "Reads notes from chosen folders.",
  author: { name: "Example Labs" },
  server: {
    type: "node",
    entry_point: "server/index.js",
    mcp_config: {
      command: "node",
      args: [
        "${__dirname}/server/index.js",
        "--limit=${user_config.limit}",
        "${user_config.folders}"
      ],
      env: { NOTES_TOKEN: "${user_config.token}", READ_ONLY: "${user_config.read_only}" },
      platform_overrides: { win32: { env: { NOTES_TOKEN: "${user_config.token}", WIN: "1" } } }
    }
  },
  user_config: {
    token: { type: "string", title: "Access token", sensitive: true, required: true },
    folders: {
      type: "directory",
      title: "Folders",
      multiple: true,
      default: ["${HOME}/Documents", "${DESKTOP}"]
    },
    limit: { type: "number", title: "Limit", default: 20, min: 1, max: 100 },
    read_only: { type: "boolean", title: "Read only", default: true }
  },
  compatibility: { platforms: ["darwin", "linux"] }
});

describe("parseMcpbManifest", () => {
  it("reads launch, user config and platforms", () => {
    expect(manifest).toMatchObject({
      name: "folder-notes",
      displayName: "Folder Notes",
      author: "Example Labs",
      serverType: "node",
      platforms: ["darwin", "linux"]
    });
    expect(manifest.userConfig.map((field) => field.key)).toEqual([
      "token",
      "folders",
      "limit",
      "read_only"
    ]);
  });

  it("refuses a manifest without a server type or launch", () => {
    expect(() => parseMcpbManifest({ name: "x", server: { type: "ruby" } })).toThrow(/server type/);
    expect(() =>
      parseMcpbManifest({ name: "x", server: { type: "node", entry_point: "a.js" } })
    ).toThrow(/mcp_config/);
    expect(
      parseMcpbManifest({ name: "x", server: { type: "uv", entry_point: "src/main.py" } })
        .serverType
    ).toBe("uv");
  });
});

describe("resolveMcpbUserValues", () => {
  it("fills defaults with host folders and refuses a missing required field", () => {
    expect(() => resolveMcpbUserValues(manifest.userConfig, {}, dirs)).toThrow(
      /Access token is required/
    );
    expect(resolveMcpbUserValues(manifest.userConfig, { token: "t-1" }, dirs)).toEqual({
      token: "t-1",
      folders: [`${home}/Documents`, dirs.desktop],
      limit: 20,
      read_only: true
    });
  });

  it("checks number bounds", () => {
    expect(() =>
      resolveMcpbUserValues(manifest.userConfig, { token: "t", limit: "500" }, dirs)
    ).toThrow(/at most 100/);
  });
});

describe("resolveMcpbLaunch", () => {
  it("substitutes variables once and spreads a multiple answer into separate arguments", () => {
    const values = resolveMcpbUserValues(
      manifest.userConfig,
      { token: "t-1", folders: ["/data/a", "/data/b"], limit: 5 },
      dirs
    );
    const launch = resolveMcpbLaunch(manifest, { installDir, platform: "darwin", values, dirs });
    expect(launch).toEqual({
      command: "node",
      args: [`${installDir}/server/index.js`, "--limit=5", "/data/a", "/data/b"],
      env: { NOTES_TOKEN: "t-1", READ_ONLY: "true" },
      cwd: installDir
    });
  });

  it("applies a platform override field by field", () => {
    const values = { token: "t-2" };
    const launch = resolveMcpbLaunch(manifest, { installDir, platform: "win32", values, dirs });
    expect(launch.env).toEqual({ NOTES_TOKEN: "t-2", WIN: "1" });
    expect(launch.command).toBe("node");
  });

  it("runs a relative binary from the bundle and a uv bundle through uv", () => {
    const binary = parseMcpbManifest({
      name: "probe",
      server: { type: "binary", entry_point: "bin/probe", mcp_config: { command: "bin/probe" } }
    });
    expect(
      resolveMcpbLaunch(binary, { installDir, platform: "win32", values: {}, dirs }).command
    ).toBe(`${path.join(installDir, "bin", "probe")}.exe`);
    const uv = parseMcpbManifest({
      name: "py",
      server: { type: "uv", entry_point: "src/main.py" }
    });
    expect(
      resolveMcpbLaunch(uv, { installDir, platform: "linux", values: {}, dirs })
    ).toMatchObject({ command: "uv", args: ["run", "--directory", installDir, "src/main.py"] });
  });
});

describe("mcpbIncompatibility", () => {
  it("names the platforms a bundle supports", () => {
    expect(mcpbIncompatibility(manifest, "darwin")).toBeUndefined();
    expect(mcpbIncompatibility(manifest, "win32")).toMatch(/darwin, linux/);
  });
});
