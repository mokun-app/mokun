import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { listLspServerStatus, pinnedNpmSpecs } from "./catalog.js";
import defaults from "./defaults.json" with { type: "json" };
import pins from "./lsp-pin.json" with { type: "json" };
import type { ServerConfig } from "../contracts/lsp-types.js";
import type { DetectProbe } from "../diagnostics/lsp-detect.js";
import { makeTempDirSync } from "@mokun/core/test-support";

/** Nothing installed anywhere — the empty-state the settings panel must render. */
const nothingInstalled: DetectProbe = {
  fileExists: () => false,
  isExecutable: () => false
};

describe("listLspServerStatus", () => {
  let workspace: string;
  const originalPath = process.env.PATH;

  beforeEach(() => {
    workspace = makeTempDirSync("mokun-lsp-catalog-");
    // A stray server on the developer's PATH must not change assertions.
    process.env.PATH = "";
  });

  afterEach(() => {
    process.env.PATH = originalPath;
  });

  it("lists every configured server even when none is installed", () => {
    const rows = listLspServerStatus(workspace, nothingInstalled);
    expect(rows.length).toBeGreaterThanOrEqual(5);
    expect(rows.every((row) => row.installed === false)).toBe(true);
    expect(rows.map((row) => row.id)).toContain("typescript");
  });

  it("carries the manual command for toolchain-owned servers", () => {
    const rust = listLspServerStatus(workspace, nothingInstalled).find((row) => row.id === "rust");
    expect(rust?.installMethod).toBe("manual");
    expect(rust?.manualCommand).toContain("rustup");
    expect(rust?.docsUrl).toBeTruthy();
  });

  it("offers an automatic install for npm-based servers", () => {
    const ts = listLspServerStatus(workspace, nothingInstalled).find(
      (row) => row.id === "typescript"
    );
    expect(ts?.installMethod).toBe("npm");
    expect(ts?.manualCommand).toBeUndefined();
  });

  it("reports a project-local server as source 'project'", () => {
    const binDir = path.join(workspace, "node_modules", ".bin");
    mkdirSync(binDir, { recursive: true });
    writeFileSync(path.join(binDir, "typescript-language-server"), "#!/bin/sh\n", { mode: 0o755 });

    const ts = listLspServerStatus(workspace).find((row) => row.id === "typescript");
    expect(ts?.installed).toBe(true);
    expect(ts?.source).toBe("project");
  });

  it("marks servers whose root marker is present as relevant, and sorts them first", () => {
    writeFileSync(path.join(workspace, "package.json"), "{}");
    const rows = listLspServerStatus(workspace, {
      fileExists: (filePath) => filePath.endsWith("package.json"),
      isExecutable: () => false
    });
    expect(rows[0]?.id).toBe("typescript");
    expect(rows[0]?.relevantForWorkspace).toBe(true);
    expect(rows.find((row) => row.id === "go")?.relevantForWorkspace).toBe(false);
  });

  it("flags linter-only servers so the UI can say what they cannot do", () => {
    const ruff = listLspServerStatus(workspace, nothingInstalled).find(
      (row) => row.id === "python-ruff"
    );
    expect(ruff?.linterOnly).toBe(true);
  });
});

describe("pinned language-server installs", () => {
  it("builds exact package@version specs and names an unpinned package", () => {
    const { specs, unpinned } = pinnedNpmSpecs(
      { method: "npm", packages: ["alpha", "beta"] },
      { alpha: "1.2.3" }
    );
    expect(specs).toEqual(["alpha@1.2.3"]);
    expect(unpinned).toEqual(["beta"]);
  });

  it("pins every npm package the catalog installs, to an exact version", () => {
    const names = new Set<string>();
    for (const config of Object.values(defaults as Record<string, ServerConfig>)) {
      if (config.install?.method !== "npm") continue;
      expect(pinnedNpmSpecs(config.install).unpinned).toEqual([]);
      for (const name of config.install.packages ?? []) names.add(name);
    }
    for (const [name, version] of Object.entries(pins.npm)) {
      expect(names.has(name)).toBe(true);
      expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    }
  });
});
