import { describe, expect, it } from "vitest";
import {
  consoleSource,
  networkTarget,
  newestErrorRow,
  readBrowserDevtools,
  type DevtoolsLogs
} from "./browser-devtools.js";

const counts = { error: 1, warning: 0, info: 1, debug: 0, total: 2 };

function logs(answer: unknown): DevtoolsLogs {
  const read = readBrowserDevtools(answer, "x");
  if (read.kind !== "logs") throw new Error("expected logs");
  return read.logs;
}

const full = {
  success: true,
  tabId: "t1",
  cursor: "c9",
  console: {
    rows: [
      { seq: 1, kind: "log", level: "info", text: "ready", at: 5 },
      {
        seq: 2,
        kind: "exception",
        level: "error",
        text: "boom",
        at: 6,
        url: "https://app.test/assets/api.ts",
        line: 42
      },
      { seq: "3", text: "dropped" }
    ],
    counts,
    omitted: 4
  },
  network: {
    rows: [
      { seq: 1, method: "GET", url: "https://app.test/ok?x=1", at: 1, status: 200, ok: true },
      { seq: 2, method: "POST", url: "https://app.test/api/session", at: 2, status: 401, ok: false }
    ],
    counts: { total: 2, failed: 1, pending: 0 },
    omitted: 0
  }
};

describe("readBrowserDevtools", () => {
  it("decodes rows, counts and omitted, dropping malformed rows", () => {
    const read = logs(full);
    expect(read.tabId).toBe("t1");
    expect(read.console.rows.map((row) => row.seq)).toEqual([1, 2]);
    expect(read.console.counts).toEqual(counts);
    expect(read.console.omitted).toBe(4);
    expect(read.network.rows[1]).toMatchObject({ method: "POST", status: 401, ok: false });
  });

  it("answers unchanged with the cursor only", () => {
    expect(
      readBrowserDevtools({ success: true, unchanged: true, tabId: "t1", cursor: "c9" }, "x")
    ).toEqual({ kind: "unchanged", tabId: "t1", cursor: "c9" });
  });

  it("reports a refusal or a malformed answer as failed", () => {
    expect(readBrowserDevtools({ success: false, error: "no tab" }, "fallback")).toEqual({
      kind: "failed",
      reason: "no tab"
    });
    expect(readBrowserDevtools(null, "fallback")).toEqual({ kind: "failed", reason: "fallback" });
    expect(readBrowserDevtools({ success: true }, "fallback")).toEqual({
      kind: "failed",
      reason: "fallback"
    });
  });
});

describe("row helpers", () => {
  it("picks the newest console error, else the newest failed request, else nothing", () => {
    expect(newestErrorRow(logs(full))).toEqual({ list: "console", seq: 2 });
    const noConsoleError = { ...full, console: { ...full.console, rows: [full.console.rows[0]] } };
    expect(newestErrorRow(logs(noConsoleError))).toEqual({ list: "network", seq: 2 });
    const clean = {
      ...noConsoleError,
      network: { ...full.network, rows: [full.network.rows[0]] }
    };
    expect(newestErrorRow(logs(clean))).toBeNull();
  });

  it("names a message's source and a request's line without the host", () => {
    const read = logs(full);
    expect(consoleSource(read.console.rows[1]!)).toBe("api.ts:42");
    expect(consoleSource(read.console.rows[0]!)).toBe("");
    expect(networkTarget(read.network.rows[0]!)).toBe("GET /ok?x=1");
  });
});
