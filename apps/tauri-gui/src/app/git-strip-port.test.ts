import { describe, expect, it, vi } from "vitest";
import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import { createGitCommitPort } from "./git-strip-port.js";

const port = (result: unknown) =>
  createGitCommitPort({
    executeRaw: vi.fn(async () => ({ kind: "ok", result }) as ExecuteOutcome)
  });

const whole = { paths: ["a.ts"], parts: [] };

describe("createGitCommitPort", () => {
  it("names the chosen hunks only for a file that goes in in pieces", async () => {
    const executeRaw = vi.fn(async () => ({ kind: "ok", result: {} }) as ExecuteOutcome);
    const commits = createGitCommitPort({ executeRaw });
    await commits.commit(whole, "x");
    expect(executeRaw).toHaveBeenLastCalledWith("commitGitFiles", {
      paths: ["a.ts"],
      message: "x"
    });
    const parts = [{ path: "a.ts", hunks: ["h1"] }];
    await commits.commit({ paths: ["a.ts"], parts }, "x");
    expect(executeRaw).toHaveBeenLastCalledWith("commitGitFiles", {
      paths: ["a.ts"],
      parts,
      message: "x"
    });
  });

  it("reads a file's hunks, or why there are none", async () => {
    const hunk = { id: "h1", text: "@@ -1 +1 @@\n-a\n+b", otherChanges: true };
    expect(await port({ success: true, hunks: [hunk, { id: 4 }] }).hunks("a.ts")).toEqual({
      hunks: [hunk]
    });
    expect(await port({ success: false, error: "gone" }).hunks("a.ts")).toEqual({ reason: "gone" });
  });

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
    expect(await port(refused).commit(whole, "x")).toEqual({
      ok: false,
      reason: "exit 128",
      identityMissing: true
    });
    expect(await port({ success: true, hash: "abc" }).commit(whole, "x")).toEqual({ ok: true });
    const merge = { conflicts: ["a.ts"], leftOut: [] };
    expect(
      await port({ success: false, error: "no", unfinishedMerge: merge }).commit(whole, "x")
    ).toMatchObject({ ok: false, unfinishedMerge: merge });
    expect(await port({ success: false, reason: "no model" }).draft(whole)).toBeNull();
  });
});
