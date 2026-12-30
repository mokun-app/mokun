import { describe, expect, it, vi } from "vitest";
import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import { createGitCommitPort } from "./git-commit-port.js";

const port = (result: unknown) =>
  createGitCommitPort({
    executeRaw: vi.fn(async () => ({ kind: "ok", result }) as ExecuteOutcome)
  });

describe("createGitCommitPort", () => {
  it("reads the files it knows how to show", async () => {
    const file = { path: "a.ts", change: "added", insertions: 1, deletions: 0, included: true };
    const answer = { success: true, files: [file, { path: "b.ts", change: "teleported" }] };
    expect(await port(answer).files()).toEqual({ files: [file] });
    expect(await port({ success: false, error: "no repository" }).files()).toEqual({
      reason: "no repository"
    });
  });

  it("tells a missing author from any other refusal", async () => {
    const refused = { success: false, error: "exit 128", identityMissing: true };
    expect(await port(refused).commit(["a.ts"], "x")).toEqual({
      ok: false,
      reason: "exit 128",
      identityMissing: true
    });
    expect(await port({ success: true, hash: "abc" }).commit(["a.ts"], "x")).toEqual({ ok: true });
    expect(await port({ success: false, reason: "no model" }).draft(["a.ts"])).toBeNull();
  });
});
