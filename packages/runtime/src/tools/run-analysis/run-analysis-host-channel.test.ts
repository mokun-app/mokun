import type { ChildProcess } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { inboxChannel } from "./run-analysis-host-channel.js";
import { AnalysisKernelHost } from "./run-analysis-kernel.js";
import { resolveBundledPython } from "./run-analysis-python.js";
import { runAnalysis } from "./run-analysis.js";

// The srt-win case, on any platform: the kernel talks to the harness through the inbox.
vi.mock("./run-analysis-host-channel.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./run-analysis-host-channel.js")>()),
  sandboxPassesNoStdin: () => true
}));

const HAS_PYTHON = resolveBundledPython() !== null || existsSync("/usr/bin/python3");

beforeAll(() => {
  if (!resolveBundledPython() && HAS_PYTHON) process.env.MOKUN_ANALYSIS_PYTHON = "/usr/bin/python3";
});
afterAll(() => {
  if (process.env.MOKUN_ANALYSIS_PYTHON === "/usr/bin/python3")
    delete process.env.MOKUN_ANALYSIS_PYTHON;
});

describe("inbox channel", () => {
  it("numbers the lines and keeps only the newest one", () => {
    const dir = makeTempDirSync("mokun-inbox-");
    const channel = inboxChannel(dir);
    channel.send('{"code":"a"}');
    expect(readdirSync(dir)).toEqual(["1.json"]);
    channel.send('{"code":"b"}');
    channel.send('{"code":"c"}');
    expect(readdirSync(dir)).toEqual(["3.json"]);
  });
});

describe.skipIf(!HAS_PYTHON)("analysis kernel without stdin", () => {
  it("serves requests and bridge replies through the inbox, state kept between calls", async () => {
    const host = new AnalysisKernelHost();
    try {
      const first = await runAnalysis({
        code: "doc = read_document('angebot.pdf')\nsumme = 1980.5\nresult = doc['text']",
        readDocument: async () => ({
          file: "angebot.pdf",
          text: "Angebot Nr. 17",
          units: [],
          tables: []
        }),
        kernelHost: host
      });
      expect(first, first.error).toMatchObject({ success: true, result: "Angebot Nr. 17" });
      const second = await runAnalysis({ code: "result = summe * 2", kernelHost: host });
      expect(second, second.error).toMatchObject({
        success: true,
        result: 3961,
        sandbox: { kernel: "reused" }
      });
    } finally {
      host.dispose();
    }
  }, 60_000);

  it("an idle kernel asked to stop exits by itself, not by a signal", async () => {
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
});
