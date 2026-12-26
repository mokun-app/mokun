import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";

import { readLineage } from "../../tools/artifact/artifact-lineage.js";
import { chatSessionRoot } from "../../workspace/chat-session-layout.js";
import { CheckpointManager } from "../../checkpoints/checkpoint-manager.js";
import { copyArtifactUnit, unitVersion } from "../../design/design-unit-copy.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { createIpcActionProcessors } from "../action-router.js";

const page = (lead: string, button: string, extra = ""): string =>
  `<!doctype html>\n<html>\n<head>\n<title>Garden</title>\n</head>\n<body>\n<h1>Garden days</h1>\n<p>${lead}</p>${extra}\n<button>${button}</button>\n</body>\n</html>\n`;

const REF = "artifacts/home/index.html";

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function setup() {
  const project = makeTempDirSync("mokun-take-over-");
  const sourceRoot = chatSessionRoot(project, "sess-a");
  const sessionRoot = chatSessionRoot(project, "sess-1");
  const sourceFile = path.join(sourceRoot, "artifacts", "landing", "index.html");
  const copyRoot = path.join(sessionRoot, "artifacts", "home");
  write(sourceFile, page("Tomatoes.", "Sign up"));
  copyArtifactUnit(sourceRoot, "artifacts/landing", copyRoot, {
    source: { kind: "chat", sessionId: "sess-a", ref: "artifacts/landing/index.html" },
    target: { kind: "design", projectId: "design-1", ref: "artifacts/home" }
  });
  const manager = new CheckpointManager(sessionRoot, "sess-1");
  const state = { sessionId: "sess-1", generating: false };
  const deps = {
    store: { getState: () => state },
    agentController: { recordDesignMoment: vi.fn() },
    resolveChatProjectRoots: () => [project],
    checkpointManager: manager,
    notifyWorkspaceFilesChanged: vi.fn()
  } as unknown as IpcServerDeps;
  const processors = createIpcActionProcessors({
    deps,
    broadcastState: vi.fn(),
    broadcastSessionListUpdated: vi.fn(),
    resolveMemoryWorkspaceHash: () => "w"
  });
  const call = async (method: string, params: unknown) => {
    for (const processor of processors) {
      const outcome = await processor.handle(method, params);
      if (outcome.handled) return outcome.result as Record<string, any>;
    }
    return {};
  };
  return {
    project,
    sourceRoot,
    sourceFile,
    copyRoot,
    copyFile: path.join(copyRoot, "index.html"),
    state,
    deps,
    call
  };
}

describe("previewTakeOver", () => {
  it("lists what the source changed, what the copy keeps and what both changed", async () => {
    const { sourceFile, copyFile, call } = setup();
    write(sourceFile, page("Tomatoes and peas.", "Join now"));
    write(copyFile, page("Tomatoes.", "Sign up").replace("Garden days", "Garden weeks"));

    const preview = await call("previewTakeOver", { ref: REF });

    expect(preview).toMatchObject({
      success: true,
      counts: { theirs: 2, ours: 1, both: 0 },
      conflicts: false,
      twoWay: false,
      upToDate: false
    });
    expect(
      preview.changes.map((c: { side: string; tag: string }) => [c.side, c.tag]).sort()
    ).toEqual([
      ["ours", "h1"],
      ["theirs", "button"],
      ["theirs", "p"]
    ]);
    expect(preview.lineage.source).toMatchObject({ sessionId: "sess-a" });
    expect(readFileSync(copyFile, "utf8")).toContain("Garden weeks");
  });

  it("says up to date for a copy that matches its source", async () => {
    const { call } = setup();
    expect(await call("previewTakeOver", { ref: REF })).toMatchObject({
      success: true,
      upToDate: true,
      changes: []
    });
  });

  it("compares two-way when the copy kept no base", async () => {
    const { sourceFile, copyRoot, call } = setup();
    rmSync(path.join(copyRoot, ".mokun", "base"), { recursive: true });
    write(sourceFile, page("Peas.", "Sign up"));
    expect(await call("previewTakeOver", { ref: REF })).toMatchObject({
      twoWay: true,
      counts: { theirs: 0, ours: 0, both: 1 }
    });
  });

  it("refuses a page that is no copy and a copy whose source is gone", async () => {
    const { project, sourceRoot, deps, call } = setup();
    write(
      path.join(chatSessionRoot(project, "sess-1"), "artifacts", "plain", "index.html"),
      page("a", "b")
    );
    expect(await call("previewTakeOver", { ref: "artifacts/plain/index.html" })).toMatchObject({
      success: false,
      code: "not_a_copy"
    });
    rmSync(path.join(sourceRoot, "artifacts", "landing"), { recursive: true });
    expect(await call("previewTakeOver", { ref: REF })).toMatchObject({
      success: false,
      code: "source_gone"
    });
    expect(await call("previewTakeOver", { ref: "notes.md" })).toMatchObject({
      code: "invalid_params"
    });
    expect(deps.notifyWorkspaceFilesChanged).not.toHaveBeenCalled();
  });
});

describe("takeOver", () => {
  it("writes the merge as one undoable version and makes the copy current", async () => {
    const { sourceRoot, sourceFile, copyFile, copyRoot, call } = setup();
    const theirs = page("Tomatoes and peas.", "Sign up");
    write(sourceFile, theirs);
    write(copyFile, page("Tomatoes.", "Sign up").replace("Garden days", "Garden weeks"));
    const before = readFileSync(copyFile, "utf8");

    const result = await call("takeOver", { ref: REF, choice: "theirs" });

    expect(result).toMatchObject({ success: true, written: true });
    expect(readFileSync(copyFile, "utf8")).toBe(theirs.replace("Garden days", "Garden weeks"));
    expect(readLineage(copyRoot)?.base).toEqual(unitVersion(sourceRoot, "artifacts/landing"));
    expect(await call("previewTakeOver", { ref: REF })).toMatchObject({
      counts: { theirs: 0, ours: 1, both: 0 }
    });

    expect(await call("undoDesignPage", { ref: REF })).toMatchObject({ success: true });
    expect(readFileSync(copyFile, "utf8")).toBe(before);
  });

  it("resolves a conflict per element and defaults the rest to theirs", async () => {
    const { sourceFile, copyFile, call } = setup();
    write(sourceFile, page("Theirs lead.", "Their button"));
    write(copyFile, page("Our lead.", "Our button"));
    const { changes } = await call("previewTakeOver", { ref: REF });
    const lead = changes.find((c: { tag: string }) => c.tag === "p");

    await call("takeOver", { ref: REF, choice: "theirs", resolutions: { [lead.id]: "ours" } });

    const merged = readFileSync(copyFile, "utf8");
    expect(merged).toContain("Our lead.");
    expect(merged).toContain("Their button");
  });

  it("keeps the page for ours and only makes the copy current", async () => {
    const { sourceFile, copyFile, copyRoot, sourceRoot, call, deps } = setup();
    write(sourceFile, page("Peas.", "Sign up"));
    const ours = readFileSync(copyFile, "utf8");

    expect(await call("takeOver", { ref: REF, choice: "ours" })).toMatchObject({
      success: true,
      written: false
    });

    expect(readFileSync(copyFile, "utf8")).toBe(ours);
    expect(readLineage(copyRoot)?.base).toEqual(unitVersion(sourceRoot, "artifacts/landing"));
    expect(deps.notifyWorkspaceFilesChanged).toHaveBeenCalled();
  });

  it("writes the source as a sibling variant for both", async () => {
    const { sourceFile, copyFile, copyRoot, call } = setup();
    const theirs = page("Tomatoes and peas.", "Join now");
    write(sourceFile, theirs);
    write(copyFile, page("Tomatoes.", "Sign up").replace("Garden days", "Garden weeks"));

    const result = await call("takeOver", { ref: REF, choice: "both" });

    expect(result).toMatchObject({ success: true, variantRef: "artifacts/home/index-update.html" });
    expect(readFileSync(path.join(copyRoot, "index-update.html"), "utf8")).toBe(theirs);
    expect(readFileSync(copyFile, "utf8")).toContain("Garden weeks");

    write(sourceFile, theirs.replace("Join now", "Join us"));
    const again = await call("takeOver", { ref: REF, choice: "both" });
    expect(again.variantRef).toBe("artifacts/home/index-update-2.html");
  });

  it("refuses a page that changed since the preview, writes nothing while the chat runs", async () => {
    const { sourceFile, copyFile, state, call } = setup();
    write(sourceFile, page("Peas.", "Sign up"));
    const preview = await call("previewTakeOver", { ref: REF });

    expect(
      await call("takeOver", {
        ref: REF,
        choice: "theirs",
        expectedModifiedAtMs: preview.modifiedAtMs - 60_000
      })
    ).toMatchObject({ success: false, code: "stale" });

    state.generating = true;
    expect(await call("takeOver", { ref: REF, choice: "theirs" })).toMatchObject({
      success: false,
      code: "page_busy"
    });
    expect(readFileSync(copyFile, "utf8")).not.toContain("Peas.");
    expect(existsSync(path.join(path.dirname(copyFile), "index-update.html"))).toBe(false);
  });

  it("rejects an unknown choice or a resolution that is not theirs or ours", async () => {
    const { call } = setup();
    expect(await call("takeOver", { ref: REF, choice: "mine" })).toMatchObject({
      code: "invalid_params"
    });
    expect(
      await call("takeOver", { ref: REF, choice: "theirs", resolutions: { x: "both" } })
    ).toMatchObject({ code: "invalid_params" });
  });
});
