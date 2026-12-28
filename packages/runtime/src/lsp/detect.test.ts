import path from "node:path";

import { describe, expect, it } from "vitest";

import { detectLspServers, findServerForExtension } from "./detect.js";
import type { DetectProbe } from "./detect.js";
import { getManagedLspBinDir, getManagedTypescriptLibDir } from "./managed-dir.js";

/** An empty machine; each test names the files and programs it has. */
const emptyMachine: DetectProbe = {
  fileExists: () => false,
  isExecutable: () => false,
  entries: () => [],
  toolEnv: () => ({ PATH: "" })
};

describe("detectLspServers", () => {
  it("returns no servers when markers exist but binaries are missing", () => {
    const workspaceRoot = "/tmp/project";
    const probe: DetectProbe = {
      ...emptyMachine,
      fileExists: (filePath) => filePath.endsWith(path.join("project", "package.json")),
      isExecutable: () => false
    };

    expect(detectLspServers(workspaceRoot, probe)).toEqual([]);
    expect(findServerForExtension(workspaceRoot, ".ts", probe)).toBeNull();
  });

  it("selects a server when marker and binary are present", () => {
    const workspaceRoot = "/tmp/project";
    const probe: DetectProbe = {
      ...emptyMachine,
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
      ...emptyMachine,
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

  it("starts a TypeScript that ships its own language server directly", () => {
    const workspaceRoot = "/tmp/project";
    const modules = path.join(workspaceRoot, "node_modules");
    const compiler = path.join(modules, ".bin", "tsc");
    const probeFor = (...files: string[]): DetectProbe => ({
      ...emptyMachine,
      fileExists: (filePath) =>
        [path.join(workspaceRoot, "package.json"), ...files].includes(filePath),
      isExecutable: (filePath) =>
        filePath === compiler || filePath.endsWith("typescript-language-server")
    });
    const lib = path.join(modules, "typescript", "lib");

    const own = detectLspServers(workspaceRoot, probeFor(lib))[0];
    expect(own?.commandPath).toBe(compiler);
    expect(own?.config).toMatchObject({ args: ["--lsp", "--stdio"], pullsDiagnostics: true });

    const classic = detectLspServers(
      workspaceRoot,
      probeFor(lib, path.join(lib, "tsserver.js"))
    )[0];
    expect(classic?.commandPath).toMatch(/typescript-language-server$/);
    expect(classic?.config.initOptions).toBeUndefined();
    expect(classic?.config.pullsDiagnostics).toBeUndefined();
  });

  it("does the same for a managed TypeScript when the project has none", () => {
    const workspaceRoot = "/tmp/project";
    const managedLib = getManagedTypescriptLibDir();
    const managedCompiler = path.join(getManagedLspBinDir(), "tsc");
    const probe: DetectProbe = {
      ...emptyMachine,
      fileExists: (filePath) =>
        filePath === path.join(workspaceRoot, "package.json") || filePath === managedLib,
      isExecutable: (filePath) => filePath === managedCompiler
    };
    expect(detectLspServers(workspaceRoot, probe)[0]?.commandPath).toBe(managedCompiler);
  });

  it("prefers pyright over ruff for python", () => {
    const workspaceRoot = "/tmp/pyproj";
    const probe: DetectProbe = {
      ...emptyMachine,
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

  it("finds a server in the user's tool environment, not in the process PATH", () => {
    const probe: DetectProbe = {
      ...emptyMachine,
      fileExists: (filePath) => filePath === path.resolve("/tmp/project/go.mod"),
      isExecutable: (filePath) => filePath === path.join("/home/ada/go/bin", "gopls"),
      toolEnv: () => ({ PATH: "/home/ada/go/bin" })
    };
    expect(findServerForExtension("/tmp/project", ".go", probe)?.commandPath).toBe(
      path.join("/home/ada/go/bin", "gopls")
    );
    expect(
      findServerForExtension("/tmp/project", ".go", { ...probe, toolEnv: () => ({ PATH: "" }) })
    ).toBeNull();
  });

  it("matches a wildcard marker by the ending of a root entry", () => {
    const probe: DetectProbe = {
      ...emptyMachine,
      entries: () => ["network.tf", "README.md"],
      isExecutable: (filePath) => filePath.endsWith("terraform-ls"),
      toolEnv: () => ({ PATH: "/opt/tools" })
    };
    expect(findServerForExtension("/tmp/project", ".tf", probe)?.id).toBe("terraform");
    expect(
      findServerForExtension("/tmp/project", ".tf", { ...probe, entries: () => ["README.md"] })
    ).toBeNull();
  });

  it("serves a Deno project with Deno even when it has a package.json", () => {
    const probe: DetectProbe = {
      ...emptyMachine,
      fileExists: (filePath) => /(deno|package)\.json$/.test(filePath),
      isExecutable: (filePath) => /(deno|typescript-language-server)$/.test(filePath),
      toolEnv: () => ({ PATH: "/opt/tools" })
    };
    expect(findServerForExtension("/tmp/project", ".ts", probe)?.id).toBe("deno");
  });
});
