import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

import { strToU8, zipSync, type Zippable } from "fflate";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";

import {
  installMcpBundle,
  mcpBundleInstallDir,
  previewMcpBundle,
  removeMcpBundleDir
} from "./mcpb-install.js";

const MANIFEST = {
  manifest_version: "0.3",
  name: "tide-tables",
  display_name: "Tide Tables",
  version: "0.2.1",
  description: "Answers tide questions for invented harbours.",
  author: { name: "Example Harbour Co" },
  server: {
    type: "node",
    entry_point: "server/index.js",
    mcp_config: {
      command: "node",
      args: ["${__dirname}/server/index.js"],
      env: { TIDE_KEY: "${user_config.api_key}" }
    }
  },
  user_config: {
    api_key: { type: "string", title: "API key", sensitive: true, required: true },
    harbour: { type: "directory", title: "Harbour data", default: "${HOME}/Documents" }
  },
  tools: [{ name: "next_high_tide", description: "Next high tide" }]
};

function writeBundle(dir: string, files: Zippable, suffix: Uint8Array = new Uint8Array()): string {
  const archive = path.join(dir, "tide-tables.mcpb");
  const zip = zipSync(files);
  writeFileSync(archive, Buffer.concat([zip, suffix]));
  return archive;
}

function bundleFiles(manifest: object = MANIFEST): Zippable {
  return {
    "manifest.json": strToU8(JSON.stringify(manifest)),
    server: { "index.js": strToU8("console.log('tide');\n") }
  };
}

function host() {
  const root = makeTempDirSync("mokun-mcpb-host-");
  return {
    bundlesRoot: path.join(root, "mcp-bundles"),
    platform: "darwin" as const,
    homeDir: path.join(root, "home")
  };
}

describe("MCP bundle install", () => {
  it("previews the manifest with resolved defaults and the archive digest", () => {
    const options = host();
    const archive = writeBundle(makeTempDirSync("mokun-mcpb-src-"), bundleFiles());
    const preview = previewMcpBundle(archive, options);
    expect(preview).toMatchObject({
      name: "tide-tables",
      displayName: "Tide Tables",
      version: "0.2.1",
      author: "Example Harbour Co",
      serverType: "node",
      signed: false,
      installed: false,
      tools: [{ name: "next_high_tide", description: "Next high tide" }]
    });
    expect(preview.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(preview.userConfig.find((field) => field.key === "harbour")?.default).toBe(
      `${options.homeDir}/Documents`
    );
  });

  it("installs into the bundles root and answers a stdio server entry", () => {
    const options = host();
    const archive = writeBundle(makeTempDirSync("mokun-mcpb-src-"), bundleFiles());
    const { digest } = previewMcpBundle(archive, options);
    const result = installMcpBundle(
      { archivePath: archive, expectedDigest: digest, userConfig: { api_key: "k-123" } },
      options
    );
    const installDir = mcpBundleInstallDir(options.bundlesRoot, "tide-tables");
    expect(result.installDir).toBe(installDir);
    expect(readFileSync(path.join(installDir, "server", "index.js"), "utf8")).toContain("tide");
    expect(JSON.parse(result.serverJson)).toEqual({
      mcpServers: {
        "tide-tables": {
          command: "node",
          args: [`${installDir}/server/index.js`],
          env: { TIDE_KEY: "k-123" },
          cwd: installDir
        }
      }
    });
    expect(result.sensitiveValues).toEqual(["k-123"]);
    expect(previewMcpBundle(archive, options).installed).toBe(true);
    expect(removeMcpBundleDir(options.bundlesRoot, installDir)).toBe(true);
    expect(existsSync(installDir)).toBe(false);
  });

  it("refuses a changed archive, a missing required answer and an unsupported platform", () => {
    const options = host();
    const dir = makeTempDirSync("mokun-mcpb-src-");
    const archive = writeBundle(dir, bundleFiles());
    const { digest } = previewMcpBundle(archive, options);
    expect(() =>
      installMcpBundle({ archivePath: archive, expectedDigest: digest, userConfig: {} }, options)
    ).toThrow(/API key is required/);
    writeBundle(dir, bundleFiles({ ...MANIFEST, version: "0.3.0" }));
    expect(() =>
      installMcpBundle(
        { archivePath: archive, expectedDigest: digest, userConfig: { api_key: "k" } },
        options
      )
    ).toThrow(/changed since the preview/);
    const linuxOnly = writeBundle(
      dir,
      bundleFiles({ ...MANIFEST, compatibility: { platforms: ["linux"] } })
    );
    expect(previewMcpBundle(linuxOnly, options).incompatibility).toMatch(/linux/);
  });

  it("reads a signed bundle by cutting off its signature block", () => {
    const options = host();
    const signature = Buffer.concat([
      Buffer.from("MCPB_SIG_V1"),
      Buffer.from([4, 0, 0, 0]),
      Buffer.from([1, 2, 3, 4]),
      Buffer.from("MCPB_SIG_END")
    ]);
    const archive = writeBundle(makeTempDirSync("mokun-mcpb-src-"), bundleFiles(), signature);
    const preview = previewMcpBundle(archive, options);
    expect(preview.signed).toBe(true);
    installMcpBundle(
      { archivePath: archive, expectedDigest: preview.digest, userConfig: { api_key: "k" } },
      options
    );
    expect(statSync(mcpBundleInstallDir(options.bundlesRoot, "tide-tables")).isDirectory()).toBe(
      true
    );
  });

  it("refuses an archive without a manifest and never removes a folder outside the root", () => {
    const options = host();
    const archive = writeBundle(makeTempDirSync("mokun-mcpb-src-"), {
      "readme.txt": strToU8("hello")
    });
    expect(() => previewMcpBundle(archive, options)).toThrow(/manifest.json is missing/);
    const outside = makeTempDirSync("mokun-mcpb-outside-");
    expect(removeMcpBundleDir(options.bundlesRoot, outside)).toBe(false);
    expect(existsSync(outside)).toBe(true);
  });
});
