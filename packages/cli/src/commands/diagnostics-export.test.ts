import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { parseDiagnosticsExportArgs, runDiagnosticsExportCommand } from "./diagnostics-export.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("parseDiagnosticsExportArgs", () => {
  const cwd = "/work";

  it("defaults to the working directory and the runtime's window", () => {
    expect(parseDiagnosticsExportArgs([], cwd)).toEqual({ outDir: "/work", sinceHours: undefined });
  });

  it("reads --out and --since-hours in both spellings", () => {
    expect(parseDiagnosticsExportArgs(["--out", "dump", "--since-hours", "6"], cwd)).toEqual({
      outDir: "/work/dump",
      sinceHours: 6
    });
    expect(parseDiagnosticsExportArgs(["--out=/tmp/dump", "--since-hours=0.5"], cwd)).toEqual({
      outDir: "/tmp/dump",
      sinceHours: 0.5
    });
  });

  it("rejects unknown flags, missing values and non-positive windows", () => {
    expect(parseDiagnosticsExportArgs(["--all"], cwd)).toBeNull();
    expect(parseDiagnosticsExportArgs(["--out"], cwd)).toBeNull();
    expect(parseDiagnosticsExportArgs(["--since-hours", "abc"], cwd)).toBeNull();
    expect(parseDiagnosticsExportArgs(["--since-hours=0"], cwd)).toBeNull();
  });
});

describe("mokun diagnostics export", () => {
  it("prints the zip path of a bundle built from the log folder", async () => {
    const root = await makeTempDir("mokun-diag-cli-");
    const logDir = path.join(root, "logs");
    await mkdir(logDir);
    await writeFile(
      path.join(logDir, "runtime.log"),
      `${new Date().toISOString()} pid=1 app started\n`
    );
    vi.stubEnv("MOKUN_LOG_DIR", logDir);
    vi.stubEnv("HOME", root);
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const code = await runDiagnosticsExportCommand(["--out", path.join(root, "out")]);
    expect(code).toBe(0);
    const printed = String(log.mock.calls[0]?.[0]);
    expect(path.basename(printed)).toMatch(/^mokun-diagnostics-.*\.zip$/);
    expect(existsSync(printed)).toBe(true);
  });

  it("exits 2 with usage on a bad flag", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await runDiagnosticsExportCommand(["--since-hours", "x"])).toBe(2);
    expect(String(err.mock.calls[0]?.[0])).toContain("Usage: mokun diagnostics export");
  });
});
