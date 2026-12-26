import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { chatSessionRoot } from "../../workspace/chat-session-layout.js";
import { CheckpointManager } from "../../checkpoints/checkpoint-manager.js";
import type { ControllerWarmSideCallOutcome } from "../../agent/controller/warm-side-call-host.js";
import { createIpcActionProcessors } from "../action-router.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";

const sends = vi.hoisted(() => ({
  admitSendOnce: vi.fn<(deps: IpcServerDeps, params: unknown) => Promise<unknown>>()
}));
vi.mock("./generation-send.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./generation-send.js")>()),
  admitSendOnce: sends.admitSendOnce
}));

const BUTTON = '<button id="cta" class="btn" type="button">Buy now</button>';
const PAGE = `<!doctype html><html><head><title>Shop</title></head><body><h1>Spring</h1>${BUTTON}<a class="btn" href="/x">Other</a></body></html>`;
const REF = "artifacts/shop/index.html";

const element = {
  tag: "button",
  id: "cta",
  classes: ["btn"],
  text: "Buy now",
  html: BUTTON,
  rect: { x: 0, y: 0, width: 100, height: 40 },
  viewport: { width: 1280, height: 800 },
  shadow: false,
  computedStyles: { "font-weight": "400" },
  path: [{ tag: "button", id: "cta", idUnique: true, nthOfType: 1, ofType: 1 }]
};

function reply(replacements: Array<{ old: string; new: string }>): ControllerWarmSideCallOutcome {
  return { ok: true, text: JSON.stringify({ replacements }) };
}

/** A code session: no chat project roots, the page is a mockup of its workspace, addressed by its route path. */
function setupMockup(answer: ControllerWarmSideCallOutcome) {
  const workspace = realpathSync(makeTempDirSync("mokun-design-quick-edit-code-"));
  const page = path.join(workspace, ".mokun", "mockups", "shop", "index.html");
  const context = setup(answer, { workspace, page });
  return { ...context, ref: `@fs${page.split(path.sep).join("/")}` };
}

function setup(answer: ControllerWarmSideCallOutcome, code?: { workspace: string; page: string }) {
  const project = code?.workspace ?? makeTempDirSync("mokun-design-quick-edit-");
  const sessionRoot = code ? code.workspace : chatSessionRoot(project, "sess-1");
  const page = code?.page ?? path.join(sessionRoot, "artifacts", "shop", "index.html");
  mkdirSync(path.dirname(page), { recursive: true });
  writeFileSync(page, PAGE);
  const state = { sessionId: "sess-1", generating: false, messages: [] };
  const moments: Array<Record<string, unknown>> = [];
  const lane = {
    run: vi.fn(async () => answer),
    noteHistoryFact: vi.fn(() => true)
  };
  const deps = {
    store: { getState: () => state },
    agentController: {
      warmSideCallLane: () => lane,
      recordDesignMoment: (moment: Record<string, unknown>) => moments.push(moment)
    },
    ...(code
      ? { workspaceRoot: code.workspace, getPreviewRoots: () => [code.workspace] }
      : { resolveChatProjectRoots: () => [project] }),
    checkpointManager: new CheckpointManager(sessionRoot, "sess-1"),
    notifyWorkspaceFilesChanged: vi.fn(),
    attachments: {
      admitReference: vi.fn(async () => ({ id: "ref-1", label: "button", kind: "reference" })),
      detach: vi.fn()
    }
  } as unknown as IpcServerDeps;
  const processors = createIpcActionProcessors({
    deps,
    broadcastState: vi.fn(),
    broadcastSessionListUpdated: vi.fn(),
    resolveMemoryWorkspaceHash: () => "w"
  });
  const call = async (method: string, params: unknown, signal?: AbortSignal) => {
    for (const processor of processors) {
      const outcome = await processor.handle(method, params, signal);
      if (outcome.handled) return outcome.result as Record<string, any>;
    }
    return {};
  };
  const quick = (extra: Record<string, unknown> = {}, signal?: AbortSignal) =>
    call(
      "requestDesignAction",
      { kind: "quickEdit", ref: REF, elements: [element], message: "bolder", ...extra },
      signal
    );
  return { page, state, lane, deps, moments, call, quick };
}

describe("requestDesignAction quickEdit", () => {
  beforeEach(() => {
    sends.admitSendOnce.mockReset();
    sends.admitSendOnce.mockResolvedValue({ success: true });
  });

  it("applies a checked answer as one undoable change and tells the history once", async () => {
    const { page, lane, call, quick } = setup(
      reply([
        {
          old: '<button id="cta" class="btn"',
          new: '<button id="cta" class="btn" style="font-weight:700"'
        }
      ])
    );
    const result = await quick();
    expect(result).toMatchObject({ success: true, fellBack: false, edits: 1, queued: false });
    expect(readFileSync(page, "utf8")).toBe(
      PAGE.replace('class="btn" type', 'class="btn" style="font-weight:700" type')
    );
    expect(sends.admitSendOnce).not.toHaveBeenCalled();

    // The brief carries the user's sentence and the selected markup; the lane is asked once.
    expect(lane.run).toHaveBeenCalledTimes(1);
    const [{ brief }] = lane.run.mock.calls[0] as unknown as [{ brief: string }];
    expect(brief).toContain("Request from the user: bolder");
    expect(brief).toContain(BUTTON);

    expect(lane.noteHistoryFact).toHaveBeenCalledTimes(1);
    expect((lane.noteHistoryFact.mock.calls[0] as unknown as [string])[0]).toContain(
      "[DESIGN QUICK EDIT]"
    );

    // History lists it as a run of the model, labelled with the sentence; undo reverts it.
    const history = await call("designPageHistory", { ref: REF });
    expect(history.changes).toMatchObject([{ source: "model", kind: "run", label: "bolder" }]);
    expect(await call("undoDesignPage", { ref: REF })).toMatchObject({ success: true });
    expect(readFileSync(page, "utf8")).toBe(PAGE);
  });

  it("names the run it wrote, which the version list shows as Mokun's change and the history can undo", async () => {
    const { page, call, quick } = setup(
      reply([
        {
          old: '<button id="cta" class="btn"',
          new: '<button id="cta" class="btn" style="font-weight:700"'
        }
      ])
    );
    const result = await quick();
    expect(typeof result.runId).toBe("string");
    const listed = await call("listDesignPageVersions", { ref: REF });
    expect(listed.versions).toMatchObject([
      { runId: result.runId, by: "mokun", kind: "run", label: "bolder", existed: true }
    ]);
    const history = await call("designPageHistory", { ref: REF });
    expect(history.changes[0].id).toBe(result.runId);
    expect(await call("undoDesignPage", { ref: REF, expectedId: result.runId })).toMatchObject({
      success: true
    });
    expect(readFileSync(page, "utf8")).toBe(PAGE);
  });

  it("writes nothing and sends nothing once the request's caller gave up while the model answered", async () => {
    const { page, lane, quick } = setup(
      reply([{ old: '<button id="cta" class="btn"', new: '<button id="cta" class="btn" hidden' }])
    );
    const caller = new AbortController();
    lane.run.mockImplementationOnce(async () => {
      caller.abort(new Error("client gone"));
      return reply([{ old: '<button id="cta" class="btn"', new: '<button id="cta" hidden' }]);
    });
    await expect(quick({}, caller.signal)).rejects.toThrow();
    expect(readFileSync(page, "utf8")).toBe(PAGE);
    expect(sends.admitSendOnce).not.toHaveBeenCalled();
  });

  it("writes the same checked answer into a code session's mockup, undoable", async () => {
    const { page, ref, call, quick } = setupMockup(
      reply([
        {
          old: '<button id="cta" class="btn"',
          new: '<button id="cta" class="btn" style="font-weight:700"'
        }
      ])
    );
    expect(await quick({ ref })).toMatchObject({ success: true, fellBack: false, edits: 1 });
    expect(readFileSync(page, "utf8")).toContain('style="font-weight:700"');
    expect(await call("undoDesignPage", { ref })).toMatchObject({ success: true });
    expect(readFileSync(page, "utf8")).toBe(PAGE);
  });

  it("falls back for a repo page that is no mockup, writing nothing", async () => {
    const { page, quick } = setupMockup(reply([]));
    const repoPage = path.join(path.dirname(page), "..", "..", "..", "notes.html");
    writeFileSync(repoPage, PAGE);
    const result = await quick({ ref: `@fs${path.resolve(repoPage).split(path.sep).join("/")}` });
    expect(result).toMatchObject({ fellBack: true, reason: "page_not_found" });
    expect(readFileSync(repoPage, "utf8")).toBe(PAGE);
  });

  it("applies the same edit when the model answers with a replace call on the page", async () => {
    const detail = [
      "<tool_call>",
      "<function=workspace_replace>",
      `<parameter=path>\n${REF}\n</parameter>`,
      '<parameter=old_string>\n<button id="cta" class="btn"\n</parameter>',
      '<parameter=new_string>\n<button id="cta" class="btn" style="font-weight:700"\n</parameter>',
      "</function>",
      "</tool_call>"
    ].join("\n");
    const { page, quick } = setup({ ok: false, reason: "tool_call", detail });
    expect(await quick()).toMatchObject({ success: true, fellBack: false, edits: 1 });
    expect(readFileSync(page, "utf8")).toBe(
      PAGE.replace('class="btn" type', 'class="btn" style="font-weight:700" type')
    );
  });

  it("falls back to an ordinary turn on an answer that does not check out, writing nothing", async () => {
    for (const answer of [
      reply([{ old: 'class="btn"', new: 'class="btn big"' }]),
      reply([{ old: "<title>Shop</title>", new: "<title>x</title>" }]),
      reply([]),
      { ok: true, text: "I made it bolder." } as ControllerWarmSideCallOutcome,
      { ok: false, reason: "truncated" } as ControllerWarmSideCallOutcome,
      { ok: false, reason: "turn_running" } as ControllerWarmSideCallOutcome
    ]) {
      sends.admitSendOnce.mockClear();
      const { page, lane, deps, quick } = setup(answer);
      const result = await quick();
      expect(result, JSON.stringify(answer)).toMatchObject({ success: true, fellBack: true });
      expect(typeof result.reason).toBe("string");
      expect(readFileSync(page, "utf8")).toBe(PAGE);
      expect(lane.noteHistoryFact).not.toHaveBeenCalled();
      // Today's path: the selection as a reference chip, the sentence as the message.
      expect(deps.attachments!.admitReference).toHaveBeenCalledTimes(1);
      expect(sends.admitSendOnce).toHaveBeenCalledWith(
        expect.anything(),
        { text: "bolder", attachments: ["ref-1"] },
        undefined
      );
    }
  });

  it("times the lane as a quick_edit moment: applied, or the reason it handed over", async () => {
    const applied = setup(reply([{ old: 'class="btn" type', new: 'class="btn x" type' }]));
    await applied.quick();
    expect(applied.moments).toMatchObject([{ moment: "quick_edit", outcome: "ok" }]);
    expect(applied.moments[0]!.durationMs).toBeGreaterThanOrEqual(0);

    const fellBack = setup({ ok: false, reason: "truncated" } as ControllerWarmSideCallOutcome);
    await fellBack.quick();
    expect(fellBack.moments).toMatchObject([
      { moment: "quick_edit", outcome: "fallback", variant: "truncated" }
    ]);
  });

  it("falls back, without asking the model, for a version on screen or a turn that started meanwhile", async () => {
    const older = setup(reply([]));
    expect(await older.quick({ view: { version: "run-3" } })).toMatchObject({
      fellBack: true,
      reason: "older_version"
    });
    expect(older.lane.run).not.toHaveBeenCalled();

    const racing = setup(reply([{ old: 'class="btn" type', new: 'class="btn x" type' }]));
    racing.lane.run.mockImplementation(async () => {
      racing.state.generating = true;
      return reply([{ old: 'class="btn" type', new: 'class="btn x" type' }]);
    });
    expect(await racing.quick()).toMatchObject({ fellBack: true, reason: "turn_running" });
    expect(readFileSync(racing.page, "utf8")).toBe(PAGE);
  });

  it("falls back when the page changed while the model answered", async () => {
    const { page, lane, quick } = setup(reply([]));
    lane.run.mockImplementation(async () => {
      writeFileSync(page, `${PAGE}<!-- edited -->`);
      return reply([{ old: 'class="btn" type', new: 'class="btn x" type' }]);
    });
    expect(await quick()).toMatchObject({ fellBack: true, reason: "stale" });
    expect(readFileSync(page, "utf8")).toBe(`${PAGE}<!-- edited -->`);
  });

  it("refuses a request without a sentence or a selection", async () => {
    const { quick } = setup(reply([]));
    expect(await quick({ message: "  " })).toMatchObject({
      success: false,
      code: "invalid_params"
    });
    expect(await quick({ elements: [] })).toMatchObject({ success: false, code: "invalid_params" });
  });
});
