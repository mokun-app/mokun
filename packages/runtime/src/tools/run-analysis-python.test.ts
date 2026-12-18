import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import {
  bundledPythonLayout,
  importedRootModules,
  resolveBundledPython,
  runPythonEngine
} from "./run-analysis-python.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("importedRootModules", () => {
  it("reads plain, aliased, comma and from imports", () => {
    const code = "import os\n  import numpy as np, pandas.io as pd\nfrom scipy.stats import norm\n";
    expect(importedRootModules(code)).toEqual(["os", "numpy", "pandas", "scipy"]);
  });

  it("scans long whitespace runs in linear time", () => {
    expect(importedRootModules(`${"\n".repeat(100_000)}x = 1`)).toEqual([]);
    expect(importedRootModules(`import os${" ".repeat(100_000)}`)).toEqual(["os"]);
    expect(importedRootModules(`import numpy${" ".repeat(100_000)}as${" ".repeat(10)}np`)).toEqual([
      "numpy"
    ]);
  });
});

describe("bundledPythonLayout", () => {
  it("resolves the POSIX install_only layout with the versioned stdlib dir", async () => {
    const resources = await makeTempDir("mokun-py-layout-");
    mkdirSync(path.join(resources, "python", "lib", "python3.13", "site-packages"), {
      recursive: true
    });

    expect(bundledPythonLayout(resources, "linux")).toEqual({
      pythonBin: path.join(resources, "python", "bin", "python3"),
      sitePackages: path.join(resources, "python", "lib", "python3.13", "site-packages")
    });
  });

  it("resolves the Windows install_only layout", async () => {
    const resources = await makeTempDir("mokun-py-layout-");

    expect(bundledPythonLayout(resources, "win32")).toEqual({
      pythonBin: path.join(resources, "python", "python.exe"),
      sitePackages: path.join(resources, "python", "Lib", "site-packages")
    });
  });

  it("reports no site-packages when the POSIX stdlib dir is absent", async () => {
    const resources = await makeTempDir("mokun-py-layout-");

    expect(bundledPythonLayout(resources, "darwin").sitePackages).toBeNull();
  });
});

describe("staged bundle detection", () => {
  it("finds the interpreter and data packages under MOKUN_RESOURCES", async () => {
    const resources = await makeTempDir("mokun-py-staged-");
    const { pythonBin, sitePackages } = bundledPythonLayout(resources);
    mkdirSync(path.dirname(pythonBin), { recursive: true });
    writeFileSync(pythonBin, "");
    const site =
      sitePackages ?? path.join(resources, "python", "lib", "python3.13", "site-packages");
    mkdirSync(path.join(site, "pandas"), { recursive: true });
    vi.stubEnv("MOKUN_ANALYSIS_PYTHON", "");
    vi.stubEnv("MOKUN_RESOURCES", resources);

    expect(resolveBundledPython()).toEqual({ pythonBin });
  });

  it("returns null without a staged interpreter", async () => {
    vi.stubEnv("MOKUN_ANALYSIS_PYTHON", "");
    vi.stubEnv("MOKUN_RESOURCES", await makeTempDir("mokun-py-empty-"));

    expect(resolveBundledPython()).toBeNull();
  });
});

describe.skipIf(resolveBundledPython() === null || process.platform === "win32")(
  "analysis process limits",
  () => {
    const limits = {
      cpuSeconds: 1,
      memoryBytes: 200 * 1024 * 1024,
      fileBytes: 1024 * 1024,
      openFiles: 256
    };
    const run = (code: string, overrides: Partial<typeof limits> = {}) =>
      runPythonEngine({
        code,
        dataPayload: { rows: null, columns: null, texts: {} },
        timeoutMs: 30_000,
        limits: { ...limits, ...overrides }
      });

    it("stops a CPU-bound program at the CPU limit, not at the wall-clock timeout", async () => {
      const started = Date.now();
      const result = await run("while True:\n    pass");
      expect(result.ok).toBe(false);
      expect(result.error).toContain("CPU limit");
      expect(Date.now() - started).toBeLessThan(15_000);
    }, 30_000);

    it("kills a process tree that grows past the memory ceiling", async () => {
      const result = await run(
        "blocks = []\nwhile True:\n    blocks.append(bytearray(50 * 1024 * 1024))",
        { cpuSeconds: 60 }
      );
      expect(result.ok).toBe(false);
      expect(result.error).toMatch(/memory limit|MemoryError/);
    }, 30_000);
  }
);
