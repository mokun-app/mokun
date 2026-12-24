import type { ChildProcess } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { AnalysisKernelHost } from "./run-analysis-kernel.js";
import { ensureAnalysisKernelRoot } from "./run-analysis-python-cache.js";
import { resolveBundledPython, runPythonEngine } from "./run-analysis-python.js";
import { runAnalysis } from "./run-analysis.js";

const HAS_PYTHON = resolveBundledPython() !== null || existsSync("/usr/bin/python3");

beforeAll(() => {
  if (!resolveBundledPython() && HAS_PYTHON) process.env.MOKUN_ANALYSIS_PYTHON = "/usr/bin/python3";
});
afterAll(() => {
  if (process.env.MOKUN_ANALYSIS_PYTHON === "/usr/bin/python3")
    delete process.env.MOKUN_ANALYSIS_PYTHON;
});

describe.skipIf(!HAS_PYTHON)("analysis kernel per session", () => {
  it("ignores an earlier request's abort once that request has settled", async () => {
    const host = new AnalysisKernelHost();
    const first = new AbortController();
    const run = (code: string, signal?: AbortSignal) =>
      runPythonEngine({
        code,
        dataPayload: { rows: null, columns: null, texts: {} },
        timeoutMs: 30_000,
        kernelHost: host,
        ...(signal ? { signal } : {})
      });
    try {
      const done = await run("x = 7\nresult = x", first.signal);
      expect(done, done.error).toMatchObject({ ok: true, result: 7 });
      first.abort();
      const next = await run("result = x");
      expect(next, next.error).toMatchObject({ ok: true, result: 7, kernel: "reused" });
    } finally {
      host.dispose();
    }
  }, 60_000);

  it("an idle kernel asked to stop closes its stdin and exits by itself", async () => {
    const host = new AnalysisKernelHost();
    const done = await runAnalysis({ code: "result = 1", kernelHost: host });
    expect(done, done.error).toMatchObject({ success: true });
    const child = (host as unknown as { kernel: { child: ChildProcess } }).kernel.child;
    const exited = new Promise<[number | null, NodeJS.Signals | null]>((resolve) =>
      child.once("close", (code, signal) => resolve([code, signal]))
    );
    host.dispose();
    expect(await exited).toEqual([0, null]);
  }, 60_000);

  it("session kernels make their out dirs inside one shared kernel root", async () => {
    const outDirs: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      const host = new AnalysisKernelHost();
      try {
        const done = await runAnalysis({ code: "result = 1", kernelHost: host });
        expect(done, done.error).toMatchObject({ success: true });
        outDirs.push((host as unknown as { kernel: { outDir: string } }).kernel.outDir);
      } finally {
        host.dispose();
      }
    }
    expect(new Set(outDirs).size).toBe(2);
    expect(outDirs.map((dir) => path.dirname(dir))).toEqual([
      ensureAnalysisKernelRoot(),
      ensureAnalysisKernelRoot()
    ]);
  }, 60_000);

  it("keeps variables and loaded inputs between calls, like a notebook", async () => {
    const dir = makeTempDirSync("mokun-kernel-");
    writeFileSync(path.join(dir, "rechnung.txt"), "Gesamtbetrag: 12.480,00 EUR");
    const host = new AnalysisKernelHost();
    try {
      // Session 2: inputs loaded in one call, `texts` used in the next.
      const first = await runAnalysis({
        code: "betrag = 12480\nresult = len(texts)",
        inputs: [{ absPath: path.join(dir, "rechnung.txt"), file: "rechnung.txt" }],
        kernelHost: host
      });
      expect(first, first.error).toMatchObject({
        success: true,
        result: 1,
        sandbox: { kernel: "new" }
      });
      const second = await runAnalysis({
        code: "result = {'texte': list(texts), 'betrag': betrag}",
        kernelHost: host
      });
      expect(second, second.error).toMatchObject({
        success: true,
        result: { texte: ["rechnung"], betrag: 12480 },
        sandbox: { kernel: "reused", state: { texts: ["rechnung"], variables: ["betrag"] } }
      });
    } finally {
      host.dispose();
    }
  }, 60_000);

  it("reports why it restarted: idle, timeout, new read roots", async () => {
    const host = new AnalysisKernelHost(150);
    try {
      expect(
        (await runAnalysis({ code: "x = 1\nresult = x", kernelHost: host })).sandbox?.kernel
      ).toBe("new");
      await new Promise((resolve) => setTimeout(resolve, 400));
      const afterIdle = await runAnalysis({ code: "result = 2", kernelHost: host });
      expect(afterIdle.sandbox).toMatchObject({
        kernel: "new",
        restarted: expect.stringContaining("idle")
      });

      const slow = await runAnalysis({
        code: "while True:\n    pass",
        kernelHost: host,
        timeoutMs: 1_000
      });
      expect(slow.success).toBe(false);
      expect(slow.error).toContain("variables and loaded inputs are gone");
      const afterTimeout = await runAnalysis({ code: "result = 3", kernelHost: host });
      expect(afterTimeout.sandbox).toMatchObject({
        kernel: "new",
        restarted: expect.stringContaining("timed out")
      });

      const folder = makeTempDirSync("mokun-kernel-roots-");
      const widened = await runAnalysis({
        code: "result = 4",
        kernelHost: host,
        readRoots: [folder]
      });
      expect(widened.sandbox).toMatchObject({ kernel: "new", restarted: "new read roots" });
      // The union carries over: the same roots again reuse the kernel.
      expect(
        (await runAnalysis({ code: "result = 5", kernelHost: host, readRoots: [folder] })).sandbox
          ?.kernel
      ).toBe("reused");
    } finally {
      host.dispose();
    }
  }, 60_000);
});
