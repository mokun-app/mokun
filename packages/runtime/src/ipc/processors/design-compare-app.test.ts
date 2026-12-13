import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import type { IpcServerDeps } from "../ipc-server-deps.js";
import { compareMockupWithApp, isCompareReport } from "./design-compare-app.js";

const SESSION = "11111111-2222-4333-8444-555555555555";
const PAGE = "<!doctype html><html><body><h1>Orders</h1></body></html>";
const MOCKUP_REF = ".mokun/mockups/orders/index.html";

function setup() {
  const worktree = realpathSync(makeTempDirSync("mokun-compare-ipc-"));
  for (const file of [MOCKUP_REF, "docs/guide.html"]) {
    const abs = path.join(worktree, file);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, PAGE);
  }
  const deps = {
    store: { getState: () => ({ sessionId: SESSION }) },
    agentController: { workspaceRoot: worktree },
    workspaceRoot: worktree,
    getPreviewRoots: () => [worktree]
  } as unknown as IpcServerDeps;
  return deps;
}

const answer = async (deps: IpcServerDeps, params: unknown) =>
  ((await compareMockupWithApp(deps, params)) as { result: Record<string, unknown> }).result;

describe("compareMockupWithApp request", () => {
  it("rejects an incomplete or malformed request", async () => {
    const deps = setup();
    for (const params of [
      undefined,
      "x",
      {},
      { ref: MOCKUP_REF },
      { url: "http://localhost:3000/" },
      { ref: "", url: "http://localhost:3000/" },
      { ref: MOCKUP_REF, url: 42 },
      { ref: MOCKUP_REF, url: `http://localhost/${"a".repeat(2100)}` },
      { ref: MOCKUP_REF, url: "http://localhost:3000/", device: "watch" },
      { ref: MOCKUP_REF, url: "http://localhost:3000/", confirmedHost: 3 }
    ]) {
      expect(await answer(deps, params)).toMatchObject({ success: false, code: "invalid_params" });
    }
  });

  it("compares only a mockup of the session's workspace", async () => {
    const deps = setup();
    for (const ref of ["docs/guide.html", ".mokun/mockups/none/index.html", "../x.html"]) {
      expect(await answer(deps, { ref, url: "http://localhost:3000/" })).toMatchObject({
        success: false,
        code: "page_not_found"
      });
    }
  });

  it("refuses an address before any page is loaded", async () => {
    const deps = setup();
    expect(await answer(deps, { ref: MOCKUP_REF, url: "file:///etc/passwd" })).toMatchObject({
      success: false,
      code: "url_invalid"
    });
    expect(
      await answer(deps, { ref: MOCKUP_REF, url: "http://169.254.169.254/latest/meta-data" })
    ).toMatchObject({ success: false, code: "url_refused" });
    expect(
      await answer(deps, { ref: MOCKUP_REF, url: "http://192.168.1.20:3000/pricing" })
    ).toMatchObject({ success: false, code: "compare_host_unconfirmed", host: "192.168.1.20" });
  });
});

describe("isCompareReport", () => {
  it("accepts a report that names the compared page and nothing else", () => {
    expect(isCompareReport({ compare_to: "http://localhost:3000", identical: true })).toBe(true);
    expect(isCompareReport({ identical: true })).toBe(false);
    expect(isCompareReport("http://localhost:3000")).toBe(false);
    expect(isCompareReport(null)).toBe(false);
  });
});
