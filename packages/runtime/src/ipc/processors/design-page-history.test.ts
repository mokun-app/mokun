import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";

import { writeLineage } from "../../tools/artifact/artifact-lineage.js";
import { chatProjectLibraryRoot, chatSessionRoot } from "../../workspace/chat-session-layout.js";
import { CheckpointManager } from "../../checkpoints/checkpoint-manager.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { DESIGN_PAGE_HISTORY_LIMIT } from "./design-page-history.js";
import { createIpcActionProcessors } from "../action-router.js";

const PAGE = `<!doctype html><html><head><title>Home</title></head><body><main><p>Intro</p><p>Intro</p></main></body></html>`;
const REF = "artifacts/home/index.html";

function setup() {
  const project = makeTempDirSync("mokun-design-history-");
  const sessionRoot = chatSessionRoot(project, "sess-1");
  const page = path.join(sessionRoot, "artifacts", "home", "index.html");
  const libraryPage = path.join(chatProjectLibraryRoot(project), "home", "index.html");
  for (const file of [page, libraryPage]) {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, PAGE);
  }
  const manager = new CheckpointManager(sessionRoot, "sess-1");
  const state = { sessionId: "sess-1", generating: false };
  const moments: Array<Record<string, unknown>> = [];
  const deps = {
    store: { getState: () => state },
    agentController: {
      recordDesignMoment: (moment: Record<string, unknown>) => moments.push(moment)
    },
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
  /** A run of the agent that rewrites the page, the way the tool write plane records it. */
  const modelWrites = (abs: string, html: string, label = "make it blue") => {
    manager.beginRun(label);
    manager.recordBeforeWrite(abs);
    writeFileSync(abs, html);
    manager.recordAfterWrite(abs);
  };
  const userEdit = (to: string, from = "Intro", selector = "body > main > p:nth-of-type(1)") =>
    call("editDesignPage", { ref: REF, edit: { kind: "text", from, to, selector } });
  return { project, page, libraryPage, manager, state, moments, call, modelWrites, userEdit };
}

describe("history moments", () => {
  it("times an undo and a redo as history_step moments, a refusal as failed", async () => {
    const { moments, call, userEdit } = setup();
    await userEdit("Hello");
    moments.length = 0;
    await call("undoDesignPage", { ref: REF });
    await call("redoDesignPage", { ref: REF });
    await call("redoDesignPage", { ref: REF });
    expect(moments).toMatchObject([
      { moment: "history_step", variant: "undo", outcome: "ok" },
      { moment: "history_step", variant: "redo", outcome: "ok" },
      { moment: "history_step", variant: "redo", outcome: "failed" }
    ]);
    // A listing is no moment.
    await call("designPageHistory", { ref: REF });
    expect(moments).toHaveLength(3);
  });
});

describe("designPageHistory start", () => {
  it("starts a copied page's history with one copy entry and no undo step", async () => {
    const { project, call } = setup();
    expect((await call("designPageHistory", { ref: REF })).start).toBeUndefined();

    writeLineage(path.join(chatSessionRoot(project, "sess-1"), "artifacts", "home"), {
      source: { kind: "chat", projectId: "chat-1", sessionId: "sess-a", ref: "artifacts/landing" },
      base: { hash: "a".repeat(64), modifiedAt: 1 },
      target: { kind: "design", projectId: "design-1", ref: "artifacts/home" },
      at: "2026-01-02T03:04:05.000Z"
    });

    const listed = await call("designPageHistory", { ref: REF });
    expect(listed).toMatchObject({
      success: true,
      changes: [],
      start: {
        id: "lineage",
        kind: "copy",
        label: "",
        startedAt: Date.parse("2026-01-02T03:04:05.000Z"),
        lineage: { source: { kind: "chat", sessionId: "sess-a" }, base: { modifiedAt: 1 } }
      }
    });
    expect(await call("undoDesignPage", { ref: REF })).toMatchObject({
      success: false,
      code: "nothing_to_undo"
    });
  });
});

describe("designPageHistory, undoDesignPage, redoDesignPage", () => {
  it("walks a user edit and a model run back to the original, and forward again", async () => {
    const { page, call, modelWrites, userEdit } = setup();
    expect(await userEdit("Hello")).toMatchObject({ success: true });
    const afterUser = readFileSync(page, "utf8");
    modelWrites(page, "<p>model page</p>");

    const listed = await call("designPageHistory", { ref: REF });
    expect(listed).toMatchObject({ success: true, busy: false, intact: true, redo: [] });
    expect(listed.changes.map((c: any) => [c.source, c.kind])).toEqual([
      ["model", "run"],
      ["user", "edit"]
    ]);
    expect(listed.changes[0].label).toBe("make it blue");

    expect(await call("undoDesignPage", { ref: REF })).toMatchObject({
      success: true,
      change: { source: "model" }
    });
    expect(readFileSync(page, "utf8")).toBe(afterUser);
    expect(await call("undoDesignPage", { ref: REF })).toMatchObject({
      success: true,
      change: { source: "user", kind: "edit" }
    });
    expect(readFileSync(page, "utf8")).toBe(PAGE);
    expect(await call("undoDesignPage", { ref: REF })).toMatchObject({
      success: false,
      code: "nothing_to_undo"
    });

    const undone = await call("designPageHistory", { ref: REF });
    expect(undone.changes).toEqual([]);
    expect(undone.redo.map((c: any) => c.source)).toEqual(["user", "model"]);

    expect(await call("redoDesignPage", { ref: REF })).toMatchObject({ success: true });
    expect(readFileSync(page, "utf8")).toBe(afterUser);
    expect(await call("redoDesignPage", { ref: REF })).toMatchObject({ success: true });
    expect(readFileSync(page, "utf8")).toBe("<p>model page</p>");
    expect(await call("redoDesignPage", { ref: REF })).toMatchObject({
      code: "nothing_to_redo"
    });
    // Undo and redo are steps, never changes of their own.
    expect((await call("designPageHistory", { ref: REF })).changes).toHaveLength(2);
  });

  it("clears what can be redone when the user or the model changes the page after an undo", async () => {
    const { page, call, modelWrites, userEdit } = setup();
    modelWrites(page, "<p>first</p>");
    await call("undoDesignPage", { ref: REF });
    expect((await call("designPageHistory", { ref: REF })).redo).toHaveLength(1);
    expect(await userEdit("New", "Intro")).toMatchObject({ success: true });
    expect((await call("designPageHistory", { ref: REF })).redo).toEqual([]);
    expect(await call("redoDesignPage", { ref: REF })).toMatchObject({ code: "nothing_to_redo" });

    await call("undoDesignPage", { ref: REF });
    modelWrites(page, "<p>second</p>", "again");
    expect(await call("redoDesignPage", { ref: REF })).toMatchObject({ code: "nothing_to_redo" });
    expect(readFileSync(page, "utf8")).toBe("<p>second</p>");
  });

  it("takes a series of tweaks back as one step", async () => {
    const { page, call } = setup();
    for (const value of ["#111111", "#222222"]) {
      await call("editDesignPage", {
        ref: REF,
        edit: { kind: "tokens", vars: { "--ink": value } }
      });
    }
    const listed = await call("designPageHistory", { ref: REF });
    expect(listed.changes).toHaveLength(1);
    expect(listed.changes[0]).toMatchObject({ source: "user", kind: "tweak" });
    await call("undoDesignPage", { ref: REF });
    expect(readFileSync(page, "utf8")).toBe(PAGE);
  });

  it("refuses while the chat is running and writes nothing", async () => {
    const { page, call, modelWrites, state } = setup();
    modelWrites(page, "<p>draft</p>");
    state.generating = true;
    expect(await call("designPageHistory", { ref: REF })).toMatchObject({ busy: true });
    for (const method of ["undoDesignPage", "redoDesignPage"]) {
      expect(await call(method, { ref: REF })).toMatchObject({ success: false, code: "page_busy" });
    }
    expect(readFileSync(page, "utf8")).toBe("<p>draft</p>");
    state.generating = false;
    expect(await call("undoDesignPage", { ref: REF })).toMatchObject({ success: true });
  });

  it("refuses a page outside the chat's folders and a ref that is no page", async () => {
    const { project, call } = setup();
    const foreign = path.join(project, "elsewhere.html");
    writeFileSync(foreign, PAGE);
    for (const ref of [
      "artifacts/../../elsewhere.html",
      foreign,
      "../x.html",
      "artifacts/none/a.html"
    ]) {
      for (const method of ["designPageHistory", "undoDesignPage", "redoDesignPage"]) {
        expect(await call(method, { ref })).toMatchObject({
          success: false,
          code: "page_not_found"
        });
      }
    }
    expect(await call("undoDesignPage", { ref: "artifacts/home/notes.txt" })).toMatchObject({
      code: "invalid_params"
    });
    expect(readFileSync(foreign, "utf8")).toBe(PAGE);
  });

  it("fails closed when something else wrote the page, and when the client shows another step", async () => {
    const { page, call, modelWrites } = setup();
    modelWrites(page, "<p>agent</p>");
    expect(await call("undoDesignPage", { ref: REF, expectedId: "run-other" })).toMatchObject({
      code: "stale"
    });
    writeFileSync(page, "<p>edited elsewhere</p>");
    expect(await call("designPageHistory", { ref: REF })).toMatchObject({ intact: false });
    expect(await call("undoDesignPage", { ref: REF })).toMatchObject({
      success: false,
      code: "stale"
    });
    expect(readFileSync(page, "utf8")).toBe("<p>edited elsewhere</p>");
  });

  it("refuses a redo once the page changed after the undo", async () => {
    const { page, call, modelWrites } = setup();
    modelWrites(page, "<p>agent</p>");
    await call("undoDesignPage", { ref: REF });
    writeFileSync(page, "<p>typed in an editor</p>");
    expect(await call("redoDesignPage", { ref: REF })).toMatchObject({ code: "stale" });
    expect(readFileSync(page, "utf8")).toBe("<p>typed in an editor</p>");
  });

  it("answers a typed failure when the pre-image is gone", async () => {
    const { page, call, manager, modelWrites } = setup();
    modelWrites(page, "<p>agent</p>");
    await rm(manager.fileVersions(page)[0]!.snapshotPath!);
    expect(await call("undoDesignPage", { ref: REF })).toMatchObject({
      code: "version_unavailable"
    });
    expect(readFileSync(page, "utf8")).toBe("<p>agent</p>");
  });

  it("does not walk back past the run that created the page", async () => {
    const { project, call, manager } = setup();
    const created = path.join(chatSessionRoot(project, "sess-1"), "artifacts", "new", "index.html");
    mkdirSync(path.dirname(created), { recursive: true });
    manager.beginRun("create it");
    manager.recordBeforeWrite(created);
    writeFileSync(created, "<p>made</p>");
    manager.recordAfterWrite(created);
    expect(await call("undoDesignPage", { ref: "artifacts/new/index.html" })).toMatchObject({
      code: "nothing_to_undo"
    });
    expect(readFileSync(created, "utf8")).toBe("<p>made</p>");
  });

  it("undoes a library page in the project library", async () => {
    const { libraryPage, call } = setup();
    const ref = "library/home/index.html";
    await call("editDesignPage", {
      ref,
      edit: { kind: "style", selector: "body > main > p:nth-of-type(1)", props: { color: "#c00" } }
    });
    expect(readFileSync(libraryPage, "utf8")).not.toBe(PAGE);
    expect(await call("undoDesignPage", { ref })).toMatchObject({ success: true });
    expect(readFileSync(libraryPage, "utf8")).toBe(PAGE);
    expect(await call("redoDesignPage", { ref })).toMatchObject({ success: true });
    expect(readFileSync(libraryPage, "utf8")).toContain("#c00");
  });

  it("lists at most the menu length and still undoes the newest", async () => {
    const { page, call, modelWrites } = setup();
    for (let index = 0; index < DESIGN_PAGE_HISTORY_LIMIT + 2; index += 1) {
      modelWrites(page, `<p>version ${index}</p>`, `run ${index}`);
    }
    const listed = await call("designPageHistory", { ref: REF });
    expect(listed.changes).toHaveLength(DESIGN_PAGE_HISTORY_LIMIT);
    expect(listed.changes[0].label).toBe(`run ${DESIGN_PAGE_HISTORY_LIMIT + 1}`);
    await call("undoDesignPage", { ref: REF });
    expect(readFileSync(page, "utf8")).toBe(`<p>version ${DESIGN_PAGE_HISTORY_LIMIT}</p>`);
  });

  it("is refused for a companion client", async () => {
    const { assertIpcMethodAuthorized } = await import("../method-risk-map.js");
    for (const method of ["designPageHistory", "undoDesignPage", "redoDesignPage"]) {
      expect(() => assertIpcMethodAuthorized(method, "companion", { ref: REF })).toThrow(
        /not allowed for companion/
      );
    }
  });
});

describe("direct manipulation through editDesignPage", () => {
  const P1 = "body > main > p:nth-of-type(1)";
  const P2 = "body > main > p:nth-of-type(2)";
  const edit = (
    call: (method: string, params: unknown) => Promise<Record<string, any>>,
    e: object
  ) => call("editDesignPage", { ref: REF, edit: e });

  it("records every gesture as a step of its own and undoes them one by one", async () => {
    const { page, call, manager } = setup();
    const gestures = [
      { kind: "spacing", selector: P1, margin: { top: "24px" } },
      { kind: "resize", selector: P2, width: "320px" },
      { kind: "reorder", selector: P2, relativeTo: P1, position: "before" }
    ];
    const states: string[] = [PAGE];
    for (const gesture of gestures) {
      expect(await edit(call, gesture)).toMatchObject({ success: true });
      states.push(readFileSync(page, "utf8"));
    }
    expect(manager.listRuns()).toHaveLength(3);
    expect(states[3]).toContain("<main><p>Intro</p><p>Intro</p></main>");
    const listed = await call("designPageHistory", { ref: REF });
    expect(listed.changes.map((change: any) => [change.source, change.kind, change.label])).toEqual(
      [
        ["user", "edit", "Move an element in the Design tab"],
        ["user", "edit", "Resize an element in the Design tab"],
        ["user", "edit", "Change spacing in the Design tab"]
      ]
    );
    for (const earlier of [2, 1, 0]) {
      expect(await call("undoDesignPage", { ref: REF })).toMatchObject({ success: true });
      expect(readFileSync(page, "utf8")).toBe(states[earlier]);
    }
    expect(await call("redoDesignPage", { ref: REF })).toMatchObject({ success: true });
    expect(readFileSync(page, "utf8")).toBe(states[1]);
  });

  it("answers the saved rules with the write, so the preview can show them", async () => {
    const { call } = setup();
    const written = await edit(call, { kind: "spacing", selector: P1, padding: { left: "16px" } });
    expect(written).toMatchObject({ success: true });
    expect(written.css).toBe(`${P1} { padding-left: 16px !important; }`);
    expect(typeof written.modifiedAtMs).toBe("number");
  });

  it("previews a style gesture without writing, and has no preview for a reorder", async () => {
    const { page, call, manager } = setup();
    const preview = await call("editDesignPage", {
      ref: REF,
      preview: true,
      edit: { kind: "resize", selector: P1, height: "40px" }
    });
    expect(preview).toEqual({ success: true, css: `${P1} { height: 40px !important; }` });
    expect(readFileSync(page, "utf8")).toBe(PAGE);
    expect(manager.listRuns()).toHaveLength(0);
    expect(
      await call("editDesignPage", {
        ref: REF,
        preview: true,
        edit: { kind: "reorder", selector: P2, relativeTo: P1, position: "before" }
      })
    ).toMatchObject({ success: false, code: "invalid_params" });
  });

  it("refuses with code stale when the page changed after the baseline, and writes nothing", async () => {
    const { page, call } = setup();
    for (const gesture of [
      { kind: "reorder", selector: P2, relativeTo: P1, position: "before" },
      { kind: "spacing", selector: P1, gap: "8px" }
    ]) {
      const result = await call("editDesignPage", {
        ref: REF,
        edit: gesture,
        expectedModifiedAtMs: 1
      });
      expect(result).toMatchObject({ success: false, code: "stale" });
    }
    expect(readFileSync(page, "utf8")).toBe(PAGE);
  });

  it("answers refusals with their code and malformed gestures as invalid", async () => {
    const { page, call } = setup();
    expect(
      await edit(call, {
        kind: "align",
        selectors: [P1, P2],
        axis: "x",
        mode: "center",
        container: { display: "block" }
      })
    ).toMatchObject({ success: false, code: "edit_align_unplaceable" });
    expect(
      await edit(call, { kind: "reorder", selector: P1, relativeTo: "body", position: "before" })
    ).toMatchObject({ success: false, code: "edit_reorder_unplaceable" });
    expect(await edit(call, { kind: "resize", selector: P1 })).toMatchObject({
      success: false,
      code: "invalid_params"
    });
    expect(readFileSync(page, "utf8")).toBe(PAGE);
  });
});
