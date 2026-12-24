import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterEach, afterAll, describe, expect, it, vi } from "vitest";

import { runAnalysis } from "./run-analysis.js";
import { resolveBundledPython } from "./run-analysis-python.js";
import { handleAnalysisTool } from "../definitions/handlers/analysis-tool-handlers.js";
import { makeTempDir, makeTempDirSync } from "@mokun/core/test-support";

// Mirror the app environment: point MOKUN_RESOURCES at the staged bundle when
// it exists so the python engine (and its matplotlib) resolves. Module-level
// because the skipIf gates below read it at collect time; removed in afterAll.
const STAGED_RESOURCES = path.join(
  path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url)))),
  "..",
  "..",
  "..",
  "packages",
  "swift-gui",
  "Mokun",
  "Resources"
);
const setResources = existsSync(path.join(STAGED_RESOURCES, "python", "bin", "python3"));
if (setResources && !process.env.MOKUN_RESOURCES) {
  process.env.MOKUN_RESOURCES = STAGED_RESOURCES;
}
afterAll(() => {
  if (setResources && process.env.MOKUN_RESOURCES === STAGED_RESOURCES) {
    delete process.env.MOKUN_RESOURCES;
  }
});

const python = resolveBundledPython();
const hasPandas =
  python && spawnSync(python.pythonBin, ["-I", "-c", "import pandas, numpy"]).status === 0;
const hasMatplotlib =
  python && spawnSync(python.pythonBin, ["-I", "-c", "import matplotlib"]).status === 0;
const dirs: string[] = [];
function fixture(
  name: string,
  body: string | Buffer
): {
  filePath: string;
  workspaceRoot: string;
} {
  const workspaceRoot = makeTempDirSync("mokun-analysis-plots-");
  dirs.push(workspaceRoot);
  const filePath = path.join(workspaceRoot, name);
  writeFileSync(filePath, body);
  return { filePath, workspaceRoot };
}
afterEach(() => {
  vi.unstubAllEnvs();
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

describe.skipIf(!hasPandas || !hasMatplotlib)("run_analysis plot channel (bundled python)", () => {
  it("delivers a matplotlib savefig into PLOT_DIR as an artifacts chart", async () => {
    const f = fixture("umsatz.csv", "region;amount\nNord;100\nSüd;250\n");
    const result = await runAnalysis({
      filePath: f.filePath,
      code: [
        "fig, ax = plt.subplots(figsize=(4,3))",
        'ax.bar(df["region"], df["amount"])',
        'ax.set_title("Umsatz je Region")',
        'fig.savefig(os.path.join(PLOT_DIR, "umsatz.png"), dpi=100)',
        'result = "chart saved"'
      ].join("\n"),
      plotsDirAbs: path.join(f.workspaceRoot, "artifacts/charts"),
      plotsDirRel: "artifacts/charts"
    });
    expect(result.success).toBe(true);
    expect(result.plots).toEqual([
      {
        path: "artifacts/charts/umsatz.png",
        fileName: "umsatz.png",
        bytes: expect.any(Number),
        format: "png"
      }
    ]);
    const bytes = readFileSync(path.join(f.workspaceRoot, "artifacts/charts/umsatz.png"));
    expect(bytes.subarray(0, 4).toString("latin1")).toBe("\u0089PNG");
    // The staging dir is cleaned after finalize.
    expect(result.plots![0]!.bytes).toBeGreaterThan(500);
    // Staging holds plots only — no library cache file reaches finalize.
    expect(result.warning).toBeUndefined();
  });

  it("keeps the matplotlib font cache in the stable cache dir and reuses it", async () => {
    const f = fixture("umsatz.csv", "region;amount\nNord;100\nSüd;250\n");
    const cacheDir = makeTempDirSync("mokun-analysis-mplcache-");
    dirs.push(cacheDir);
    const run = () =>
      runAnalysis({
        filePath: f.filePath,
        code: [
          "fig, ax = plt.subplots()",
          'ax.bar(df["region"], df["amount"])',
          'fig.savefig(os.path.join(PLOT_DIR, "umsatz.png"), dpi=72)',
          'result = "ok"'
        ].join("\n"),
        plotsDirAbs: path.join(f.workspaceRoot, "artifacts/charts"),
        plotsDirRel: "artifacts/charts",
        pythonCacheDir: cacheDir
      });
    const fontCache = () => readdirSync(cacheDir).filter((n) => /^fontlist-.*\.json$/.test(n));

    const first = await run();
    expect(first.success).toBe(true);
    expect(first.warning).toBeUndefined();
    expect(first.plots?.map((p) => p.fileName)).toEqual(["umsatz.png"]);
    expect(fontCache()).toHaveLength(1);
    const cacheFile = path.join(cacheDir, fontCache()[0]!);
    const builtAt = statSync(cacheFile).mtimeMs;

    const second = await run();
    expect(second.success).toBe(true);
    expect(second.warning).toBeUndefined();
    // Reused, not rebuilt: the font scan is a one-time cost per cache dir.
    expect(statSync(cacheFile).mtimeMs).toBe(builtAt);
  }, 90_000);

  it("writes nothing without a savefig and still succeeds", async () => {
    const f = fixture("data.csv", "x\n1\n");
    const result = await runAnalysis({
      filePath: f.filePath,
      code: "result = len(df)",
      plotsDirAbs: path.join(f.workspaceRoot, "artifacts/charts"),
      plotsDirRel: "artifacts/charts"
    });
    expect(result.success).toBe(true);
    expect(result.plots).toBeUndefined();
    expect(existsSync(path.join(f.workspaceRoot, "artifacts/charts"))).toBe(false);
  });

  it("rejects writes outside PLOT_DIR with the remedy in the message", async () => {
    const f = fixture("data.csv", "x\n1\n");
    const result = await runAnalysis({
      filePath: f.filePath,
      code: [
        // os is preloaded (path-joining on PLOT_DIR only); no import needed.
        'open(os.path.join(PLOT_DIR, "..", "escape.txt"), "w").write("nope")'
      ].join("\n"),
      plotsDirAbs: path.join(f.workspaceRoot, "artifacts/charts"),
      plotsDirRel: "artifacts/charts"
    });
    expect(result.success).toBe(false);
    expect(result.error).toContain("PLOT_DIR");
  });

  it("handler surfaces plots[] with a mention note and checkpoints each file", async () => {
    const f = fixture("umsatz.csv", "region;amount\nNord;1\n");
    const checkpoints: string[] = [];
    const result = JSON.parse(
      (await handleAnalysisTool(
        "run_analysis",
        {
          file: "umsatz.csv",
          code: [
            "fig, ax = plt.subplots()",
            'ax.plot(df["region"], df["amount"])',
            'fig.savefig(os.path.join(PLOT_DIR, "linie.png"), dpi=100)'
          ].join("\n")
        },
        {
          workspaceRoot: f.workspaceRoot,
          checkpointManager: { recordBeforeWrite: (p) => checkpoints.push(p) }
        }
      ))!
    ) as { success: boolean; plots?: Array<{ path: string }>; note?: string };
    expect(result.success).toBe(true);
    expect(result.plots![0]!.path).toBe("artifacts/charts/linie.png");
    expect(result.note).toContain("artifacts/charts/linie.png");
    expect(checkpoints).toEqual(["artifacts/charts/linie.png"]);
  });
});

it("plot channel stays off without a bundled matplotlib", async () => {
  vi.stubEnv("MOKUN_ANALYSIS_PYTHON", "/nonexistent/mokun-python");
  const f = fixture("data.csv", "x\n1\n");
  const result = await runAnalysis({
    filePath: f.filePath,
    code: "return rows.length",
    plotsDirAbs: path.join(f.workspaceRoot, "artifacts/charts"),
    plotsDirRel: "artifacts/charts"
  });
  expect(result.success).toBe(true);
  expect(result.plots).toBeUndefined();
  expect(existsSync(path.join(f.workspaceRoot, "artifacts/charts"))).toBe(false);
});

it("finalizePlots ignores an empty/missing staging dir", async () => {
  const { finalizePlots } = await import("./run-analysis-plots.js");
  const staging = await makeTempDir("mokun-plots-empty-");
  const dest = await makeTempDir("mokun-plots-dest-");
  const checkpoints: string[] = [];
  const result = await finalizePlots(staging, dest, {
    checkpointBeforeWrite: (f) => checkpoints.push(f)
  });
  expect(result).toEqual({ plots: [], dropped: [] });
  expect(checkpoints).toEqual([]);
  expect((await readdir(dest)).length).toBe(0);
});
