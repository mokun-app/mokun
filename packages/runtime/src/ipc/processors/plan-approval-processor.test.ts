import { beforeEach, describe, expect, it, vi } from "vitest";
import { ComposerAdmissionLedger } from "../../agent/composer/composer-admission-ledger.js";
import { phrase, renderBasePhrase } from "../../display-catalog/render-phrase.js";
import { IpcActionAbortedError } from "../ipc-action-deadline.js";
import { localizeActionResult } from "../localized-state.js";

const preflight = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock("./generation-model-preflight.js", () => ({
  rejectUnavailableModel: () => preflight.run()
}));

const { handleGenerationAction } = await import("./generation-processor.js");

function planDeps() {
  let state: Record<string, any> = {
    sessionId: "session-1",
    approvalMode: "plan",
    generating: false,
    messages: [
      {
        id: "plan-1",
        order: 1,
        role: "assistant",
        text: "Plan: touch one file.",
        createdAt: 1,
        planApproval: true
      }
    ],
    attachments: []
  };
  const store = {
    getState: () => state,
    setState: (updater: any) => {
      state = typeof updater === "function" ? updater(state) : updater;
    }
  };
  const sendComposer = vi.fn(async () => undefined);
  const deps = {
    store,
    workspaceRoot: "/workspace",
    agentController: { sendComposer, composerAdmissions: new ComposerAdmissionLedger() }
  } as any;
  return { store, sendComposer, deps };
}

const call = (deps: any, params: unknown): Promise<any> =>
  handleGenerationAction({ deps, broadcastState: vi.fn() }, "resolvePlanApproval", params);

function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { opened, open };
}

beforeEach(() => {
  preflight.run.mockReset();
  preflight.run.mockResolvedValue(undefined);
});

describe("resolvePlanApproval atomicity", () => {
  it("puts plan mode back when the admission throws", async () => {
    const { store, deps } = planDeps();
    preflight.run.mockRejectedValue(new IpcActionAbortedError("sendMessage", "deadline"));
    await expect(call(deps, { messageId: "plan-1", decision: "approve" })).rejects.toThrow(
      IpcActionAbortedError
    );
    expect(store.getState().approvalMode).toBe("plan");
    expect(store.getState().messages.some((m: any) => m.planApproval)).toBe(true);
    preflight.run.mockResolvedValue(undefined);
    const retry = await call(deps, { messageId: "plan-1", decision: "approve" });
    expect(retry.result.success).toBe(true);
    expect(store.getState().approvalMode).toBe("accept-edits");
  });

  it("keeps a mode the user picked while the admission was pending", async () => {
    const { store, deps } = planDeps();
    const hold = gate();
    preflight.run.mockImplementation(async () => {
      await hold.opened;
      return { success: false, reason: "model gone" };
    });
    const pending = call(deps, { decision: "approve" });
    store.setState((prev: any) => ({ ...prev, approvalMode: "full-auto" }));
    hold.open();
    const result = await pending;
    expect(result.result).toMatchObject({ success: false, reason: "model gone" });
    expect(store.getState().approvalMode).toBe("full-auto");
  });

  it("keeps a mode the user picked while a throwing admission was pending", async () => {
    const { store, deps } = planDeps();
    const hold = gate();
    preflight.run.mockImplementation(async () => {
      await hold.opened;
      throw new IpcActionAbortedError("sendMessage", "client_disconnected");
    });
    const pending = call(deps, { decision: "approve" });
    store.setState((prev: any) => ({ ...prev, approvalMode: "ask" }));
    hold.open();
    await expect(pending).rejects.toThrow(IpcActionAbortedError);
    expect(store.getState().approvalMode).toBe("ask");
  });
});

describe("resolvePlanApproval without some steps", () => {
  const withSteps = () => {
    const made = planDeps();
    const todos = ["a", "b", "c"].map((id) => ({
      id,
      content: `Step ${id}`,
      status: "pending"
    }));
    made.store.setState((prev: any) => ({
      ...prev,
      todos,
      messages: prev.messages.map((m: any) => ({
        ...m,
        planSteps: todos.map(({ id, content }) => ({ id, title: content }))
      }))
    }));
    return { ...made, todos };
  };

  it("names them in the proceed turn and takes them off the task list", async () => {
    const { store, sendComposer, deps } = withSteps();
    const done = await call(deps, { decision: "approve", leaveOut: ["b", "unknown"] });
    expect(done.result.success).toBe(true);
    const text = (sendComposer.mock.calls as unknown[][])[0]![0];
    expect(text).toContain("Leave these steps out:\n- Step b\n");
    expect(text).not.toContain("Step a");
    expect(store.getState().todos.map((todo: any) => todo.id)).toEqual(["a", "c"]);
    expect(store.getState().messages[0]).not.toHaveProperty("planSteps");
  });

  it("puts the task list back when the turn is refused, and refuses a plan without steps", async () => {
    const { store, sendComposer, deps, todos } = withSteps();
    preflight.run.mockResolvedValue({ success: false, reason: "model gone" });
    await call(deps, { decision: "approve", leaveOut: ["b"] });
    expect(store.getState().todos).toBe(todos);
    const none = await call(deps, { decision: "approve", leaveOut: ["a", "b", "c"] });
    expect(none.result.success).toBe(false);
    expect(store.getState().approvalMode).toBe("plan");
    expect(sendComposer).not.toHaveBeenCalled();
  });
});

describe("resolvePlanApproval answer latch", () => {
  it("refuses an approve that arrives while feedback is being admitted", async () => {
    const { store, sendComposer, deps } = planDeps();
    const hold = gate();
    preflight.run.mockImplementation(async () => {
      await hold.opened;
      return undefined;
    });
    const feedback = call(deps, { decision: "request_changes", feedback: "More detail" });
    const approve = await call(deps, { decision: "approve" });
    expect(approve.result).toMatchObject({
      success: false,
      reason: renderBasePhrase(phrase("plan.refused.answered"))
    });
    expect(store.getState().approvalMode).toBe("plan");
    hold.open();
    expect((await feedback).result.success).toBe(true);
    expect(sendComposer).toHaveBeenCalledTimes(1);
    expect(sendComposer).toHaveBeenCalledWith("More detail", expect.any(Object));
    expect(store.getState().approvalMode).toBe("plan");
  });

  it("refuses a feedback that arrives while an approve is being admitted", async () => {
    const { store, sendComposer, deps } = planDeps();
    const hold = gate();
    preflight.run.mockImplementation(async () => {
      await hold.opened;
      return undefined;
    });
    const approve = call(deps, { decision: "approve" });
    const feedback = await call(deps, { decision: "request_changes", feedback: "More detail" });
    expect(feedback.result.success).toBe(false);
    expect(feedback.result.displayPhrases).toEqual({ reason: { key: "plan.refused.answered" } });
    hold.open();
    expect((await approve).result.success).toBe(true);
    expect(sendComposer).toHaveBeenCalledTimes(1);
    expect(store.getState().approvalMode).toBe("accept-edits");
  });

  it("answers a second feedback with different text as already answered", async () => {
    const { sendComposer, deps } = planDeps();
    const hold = gate();
    preflight.run.mockImplementation(async () => {
      await hold.opened;
      return undefined;
    });
    const first = call(deps, { decision: "request_changes", feedback: "Add tests" });
    const second = await call(deps, { decision: "request_changes", feedback: "Drop tests" });
    expect(second.result.success).toBe(false);
    hold.open();
    expect((await first).result.success).toBe(true);
    expect(sendComposer).toHaveBeenCalledTimes(1);
    expect(sendComposer).toHaveBeenCalledWith("Add tests", expect.any(Object));
  });

  it("lets the same answer retried in flight join the first outcome", async () => {
    const { sendComposer, deps } = planDeps();
    const hold = gate();
    preflight.run.mockImplementation(async () => {
      await hold.opened;
      return undefined;
    });
    const first = call(deps, { decision: "approve" });
    const retry = call(deps, { decision: "approve" });
    hold.open();
    const [a, b] = await Promise.all([first, retry]);
    expect(a.result.success).toBe(true);
    expect(b.result.success).toBe(true);
    expect(sendComposer).toHaveBeenCalledTimes(1);
  });

  it("frees the latch after a refusal so the card stays answerable", async () => {
    const { deps } = planDeps();
    preflight.run.mockResolvedValueOnce({ success: false, reason: "model gone" });
    const refused = await call(deps, { decision: "request_changes", feedback: "A" });
    expect(refused.result.success).toBe(false);
    const again = await call(deps, { decision: "request_changes", feedback: "B" });
    expect(again.result.success).toBe(true);
  });
});

describe("resolvePlanApproval refusals", () => {
  const modelGone = {
    success: false,
    reason: renderBasePhrase(phrase("plan.refused.stale")),
    code: "model_not_found",
    displayPhrases: { reason: phrase("plan.refused.stale") }
  };

  it("carries the admission's display phrase and code to the caller's language", async () => {
    const { deps } = planDeps();
    preflight.run.mockResolvedValue(modelGone);
    const { result } = await call(deps, { decision: "approve" });
    expect(result).toMatchObject({ success: false, code: "model_not_found" });
    expect(result.displayPhrases).toEqual(modelGone.displayPhrases);
    const german = localizeActionResult("resolvePlanApproval", result, "de") as { reason: string };
    expect(german.reason).toBe("Ein neuerer Plan hat diesen ersetzt.");
  });

  it("names a refusal without a reason from the catalog", async () => {
    const { deps } = planDeps();
    preflight.run.mockResolvedValue({ success: false });
    const { result } = await call(deps, { decision: "request_changes", feedback: "x" });
    expect(result.displayPhrases).toEqual({ reason: { key: "plan.refused.not_sent" } });
    expect(result.reason).toBe(renderBasePhrase(phrase("plan.refused.not_sent")));
  });
});
