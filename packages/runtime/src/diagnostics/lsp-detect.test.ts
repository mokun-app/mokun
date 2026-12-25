import path from "node:path";

import { describe, expect, it } from "vitest";

import { detectLspServers, findServerForExtension } from "./lsp-detect.js";
import type { DetectProbe } from "./lsp-detect.js";

describe("detectLspServers", () => {
  it("returns no servers when markers exist but binaries are missing", () => {
    const workspaceRoot = "/tmp/project";
    const probe: DetectProbe = {
      fileExists: (filePath) => filePath.endsWith(path.join("project", "package.json")),
      isExecutable: () => false
    };

    expect(detectLspServers(workspaceRoot, probe)).toEqual([]);
    expect(findServerForExtension(workspaceRoot, ".ts", probe)).toBeNull();
  });

  it("selects a server when marker and binary are present", () => {
    const workspaceRoot = "/tmp/project";
    const probe: DetectProbe = {
      fileExists: (filePath) => filePath.endsWith(path.join("project", "package.json")),
      isExecutable: (filePath) => filePath.endsWith("typescript-language-server")
    };

    const servers = detectLspServers(workspaceRoot, probe);
    expect(servers).toHaveLength(1);
    expect(servers[0]?.id).toBe("typescript");
    expect(findServerForExtension(workspaceRoot, ".ts", probe)?.id).toBe("typescript");
  });

  it("hands over the managed TypeScript only when it ships tsserver.js", () => {
    const workspaceRoot = "/tmp/project";
    const probeFor = (managedHasServer: boolean): DetectProbe => ({
      fileExists: (filePath) =>
        filePath.endsWith(path.join("project", "package.json")) ||
        (managedHasServer && filePath.endsWith(path.join("typescript", "lib", "tsserver.js"))),
      isExecutable: (filePath) => filePath.endsWith("typescript-language-server")
    });

    const usable = detectLspServers(workspaceRoot, probeFor(true))[0];
    expect(usable?.config.initOptions).toMatchObject({
      tsserver: { path: expect.stringContaining(path.join("typescript", "lib")) }
    });
    expect(detectLspServers(workspaceRoot, probeFor(false))[0]?.config.initOptions).toBeUndefined();
  });

  it("prefers pyright over ruff for python", () => {
    const workspaceRoot = "/tmp/pyproj";
    const probe: DetectProbe = {
      fileExists: (filePath) =>
        filePath.endsWith(path.join("pyproj", "pyproject.toml")) ||
        filePath.endsWith(path.join("pyproj", "ruff.toml")),
      isExecutable: (filePath) =>
        filePath.endsWith("pyright-langserver") || filePath.endsWith("ruff")
    };

    const servers = detectLspServers(workspaceRoot, probe);
    expect(servers.some((server) => server.id === "python")).toBe(true);
    expect(servers.some((server) => server.id === "python-ruff")).toBe(false);
  });
});
