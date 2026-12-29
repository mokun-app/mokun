import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";

import { CheckpointManager } from "../../checkpoints/checkpoint-manager.js";
import { chatSessionRoot } from "../../workspace/chat-session-layout.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { handleDesignPageHistoryAction } from "./design-page-history.js";
import { handleDesignRequestAction } from "./design-request-processor.js";

const PAGE = `<!doctype html><html><head><title>Plans</title></head><body><main><p class="plan" id="a">One</p><p class="plan">Two</p><p class="plan" style="color: blue">Three</p></main></body></html>`;
const REF = "artifacts/plans/index.html";

function setup() {
  const project = makeTempDirSync("mokun-design-alike-");
  const sessionRoot = chatSessionRoot(project, "sess-1");
  const page = path.join(sessionRoot, ...REF.split("/"));
  mkdirSync(path.dirname(page), { recursive: true });
  writeFileSync(page, PAGE);
  const deps = {
    store: { getState: () => ({ sessionId: "sess-1", generating: false }) },
    agentController: { recordDesignMoment: () => undefined },
    resolveChatProjectRoots: () => [project],
    checkpointManager: new CheckpointManager(sessionRoot, "sess-1"),
    notifyWorkspaceFilesChanged: vi.fn()
  } as unknown as IpcServerDeps;
  const call = async (method: string, params: unknown) => {
    const handler = /History|^(undo|redo)/.test(method)
      ? handleDesignPageHistoryAction
      : handleDesignRequestAction;
    const outcome = await handler({ deps }, method, params);
    return outcome.handled ? (outcome.result as Record<string, unknown>) : {};
  };
  return { page, call };
}

const edit = (props: Record<string, string>, alike = true) => ({
  ref: REF,
  edit: { kind: "style", selector: "#a", props, ...(alike ? { alike: true } : {}) }
});

describe("listAlikeDesignElements", () => {
  it("lists what a change would reach and what it leaves, without writing", async () => {
    const { page, call } = setup();
    expect(await call("listAlikeDesignElements", { ref: REF, selector: "#a" })).toEqual({
      success: true,
      selectors: ["#a", "body > main > p:nth-of-type(2)", "body > main > p:nth-of-type(3)"],
      kept: [],
      own: {}
    });
    expect(
      await call("listAlikeDesignElements", { ref: REF, selector: "#a", props: { color: "red" } })
    ).toMatchObject({
      selectors: ["#a", "body > main > p:nth-of-type(2)"],
      kept: ["body > main > p:nth-of-type(3)"]
    });
    expect(readFileSync(page, "utf8")).toBe(PAGE);
  });

  it("answers a bad request and a missing element with a code", async () => {
    const { call } = setup();
    expect(await call("listAlikeDesignElements", { ref: REF })).toMatchObject({
      code: "invalid_params"
    });
    expect(await call("listAlikeDesignElements", { ref: REF, selector: "#nothing" })).toMatchObject(
      { success: false, code: "edit_target_missing" }
    );
  });
});

describe("editDesignPage with alike", () => {
  it("previews without writing, then writes one step that undo and redo take whole", async () => {
    const { page, call } = setup();
    await call("editDesignPage", edit({ "font-size": "20px" }, false));
    const single = readFileSync(page, "utf8");
    const preview = await call("editDesignPage", { ...edit({ color: "red" }), preview: true });
    expect(preview.css).toContain("body > main > p:nth-of-type(2) { color: red !important; }");
    expect(readFileSync(page, "utf8")).toBe(single);

    await call("editDesignPage", edit({ color: "red" }));
    await call("editDesignPage", edit({ color: "green" }));
    const all = readFileSync(page, "utf8");
    expect(all).toContain("body > main > p:nth-of-type(2) { color: green !important; }");
    expect(all).not.toContain("p:nth-of-type(3) {");

    expect(await call("undoDesignPage", { ref: REF })).toMatchObject({ success: true });
    expect(readFileSync(page, "utf8")).toBe(single);
    expect(await call("redoDesignPage", { ref: REF })).toMatchObject({ success: true });
    expect(readFileSync(page, "utf8")).toBe(all);
  });

  it("refuses a change made against an older page", async () => {
    const { page, call } = setup();
    expect(
      await call("editDesignPage", { ...edit({ color: "red" }), expectedModifiedAtMs: 1 })
    ).toMatchObject({ success: false, code: "stale" });
    expect(readFileSync(page, "utf8")).toBe(PAGE);
  });

  it("refuses a malformed scope", async () => {
    const { call } = setup();
    for (const extra of [{ alike: "yes" }, { alike: true, previous: { color: 1 } }]) {
      const params = edit({ color: "red" }, false);
      expect(
        await call("editDesignPage", { ...params, edit: { ...params.edit, ...extra } })
      ).toMatchObject({ code: "invalid_params" });
    }
  });
});
