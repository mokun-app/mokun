// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useDesignComments } from "./use-design-comments.js";

const anchor = {
  selector: "main > button",
  label: "Button · Weiter",
  rect: { x: 1, y: 2, width: 3, height: 4 },
  viewport: { width: 390, height: 844 }
};

const pin = {
  id: "cm-1",
  anchor,
  text: "Bigger",
  author: "user",
  createdAt: "2026-10-08T00:00:00Z"
};

type SendHandler = (params: Record<string, unknown>) => unknown | Promise<unknown>;

function store(updates: unknown[], onSend: SendHandler = () => sentAnswer(["cm-1"])) {
  const calls: Array<{ method: string; params: unknown; sessionId?: string }> = [];
  return {
    calls,
    executeRaw: vi.fn(
      async (method: string, params?: unknown, options?: { sessionId?: string }) => {
        calls.push({
          method,
          params,
          ...(options?.sessionId ? { sessionId: options.sessionId } : {})
        });
        if (method === "updateArtifactComments")
          return { kind: "ok" as const, result: updates.shift() };
        if (method === "sendArtifactComments")
          return { kind: "ok" as const, result: await onSend(params as Record<string, unknown>) };
        return { kind: "ok" as const, result: { revision: 0, comments: [], send: null } };
      }
    )
  };
}

/** The runtime's answer to a send: the pins it marked sent are no longer open. */
function sentAnswer(ids: string[], revision = 2) {
  return {
    success: true,
    sentIds: ids,
    queued: false,
    revision,
    comments: [{ ...pin, sentAt: "2026-10-08T00:01:00Z" }],
    send: null
  };
}

function hook(fake: ReturnType<typeof store>, focusChat = vi.fn(async () => undefined)) {
  return renderHook(() =>
    useDesignComments({
      chatStore: fake as never,
      sessionId: "s1",
      pageRef: "artifacts/a/a.html",
      focusChat
    })
  );
}

describe("useDesignComments", () => {
  it("adds a pin, then sends open pins through the runtime, which marks them sent", async () => {
    const fake = store([{ revision: 1, comments: [pin], send: { ids: ["cm-1"] } }]);
    const focusChat = vi.fn(async () => undefined);
    const { result } = hook(fake, focusChat);
    await act(async () => {
      await result.current.add(anchor, "Bigger");
    });
    expect(fake.calls).toContainEqual({
      method: "updateArtifactComments",
      params: {
        sessionId: "s1",
        path: "artifacts/a/a.html",
        baseRevision: 0,
        ops: [{ op: "add", anchor, text: "Bigger" }]
      }
    });
    await waitFor(() => expect(result.current.pins.send?.ids).toEqual(["cm-1"]));
    await act(async () => result.current.send());
    expect(focusChat).toHaveBeenCalledWith("s1");
    const sent = fake.calls.find((c) => c.method === "sendArtifactComments");
    expect(sent?.params).toEqual({
      sessionId: "s1",
      path: "artifacts/a/a.html",
      clientMessageId: expect.any(String)
    });
    expect(sent?.sessionId).toBe("s1");
    await waitFor(() => expect(result.current.pins.send).toBeNull());
    expect(result.current.pins.pins[0]?.sentAt).toBeDefined();
    expect(fake.calls.filter((c) => c.method === "updateArtifactComments")).toHaveLength(1);
  });

  it("saves a pin placed on a motion page with the time and scene it was placed at", async () => {
    const fake = store([{ revision: 1, comments: [pin], send: null }]);
    const { result } = hook(fake);
    await act(async () => {
      await result.current.add(anchor, "Slower", { at: 3.25, scene: "reveal" });
    });
    expect(fake.calls).toContainEqual({
      method: "updateArtifactComments",
      params: {
        sessionId: "s1",
        path: "artifacts/a/a.html",
        baseRevision: 0,
        ops: [{ op: "add", anchor, text: "Slower", at: 3.25, scene: "reveal" }]
      }
    });
  });

  it("never sends twice while a send is on its way", async () => {
    let release: () => void = () => undefined;
    const fake = store(
      [{ revision: 1, comments: [pin], send: { ids: ["cm-1"] } }],
      () =>
        new Promise((resolve) => {
          release = () => resolve(sentAnswer(["cm-1"]));
        })
    );
    const { result } = hook(fake);
    await act(async () => {
      await result.current.add(anchor, "Bigger");
    });
    await waitFor(() => expect(result.current.pins.send?.ids).toEqual(["cm-1"]));
    let first: Promise<boolean> = Promise.resolve(false);
    await act(async () => {
      first = result.current.send();
      await Promise.resolve();
    });
    await waitFor(() => expect(result.current.sending).toBe(true));
    await act(async () => result.current.send());
    await waitFor(() =>
      expect(fake.calls.filter((c) => c.method === "sendArtifactComments")).toHaveLength(1)
    );
    await act(async () => {
      release();
      await first;
    });
    expect(result.current.sending).toBe(false);
    expect(fake.calls.filter((c) => c.method === "sendArtifactComments")).toHaveLength(1);
  });

  it("sends one pin from its card on its own, and never marks it sent client-side", async () => {
    const fake = store([{ revision: 1, comments: [pin], send: { ids: ["cm-1"] } }], (params) =>
      sentAnswer(params.pinIds as string[], 3)
    );
    const { result } = hook(fake);
    await act(async () => {
      await result.current.add(anchor, "Bigger");
    });
    await waitFor(() => expect(result.current.pins.pins).toHaveLength(1));
    await act(async () => result.current.sendPin("cm-1"));
    const sends = fake.calls.filter((c) => c.method === "sendArtifactComments");
    expect(sends.map((c) => c.params)).toEqual([expect.objectContaining({ pinIds: ["cm-1"] })]);
    expect(fake.calls.some((c) => JSON.stringify(c.params).includes("mark_sent"))).toBe(false);
  });

  it("re-applies ops once on a revision conflict", async () => {
    const fake = store([
      { success: false, conflict: true, revision: 4, comments: [], send: null },
      { success: true, revision: 5, comments: [], send: null }
    ]);
    const { result } = hook(fake);
    await act(async () => result.current.remove("cm-9"));
    await waitFor(() => expect(result.current.pins.revision).toBe(5));
    const updates = fake.calls.filter((c) => c.method === "updateArtifactComments");
    expect(updates.map((c) => (c.params as { baseRevision: number }).baseRevision)).toEqual([0, 4]);
  });

  it("shows a refused pin's reason, then reopens a resolved pin", async () => {
    const fake = store([
      { success: false, conflict: false, error: "Limit reached", revision: 0, comments: [] },
      { success: true, revision: 1, comments: [], send: null },
      { success: true, revision: 2, comments: [], send: null }
    ]);
    const { result } = hook(fake);
    let saved = true;
    await act(async () => {
      saved = await result.current.add(anchor, "Bigger");
    });
    expect(saved).toBe(false);
    expect(result.current.error).toBe("Limit reached");
    await act(async () => {
      saved = await result.current.add(anchor, "Bigger");
    });
    expect(saved).toBe(true);
    expect(result.current.error).toBeNull();
    await act(async () => result.current.reopen("cm-1"));
    const last = fake.calls.filter((c) => c.method === "updateArtifactComments").pop();
    expect(last?.params).toMatchObject({ ops: [{ op: "update", id: "cm-1", resolved: false }] });
  });

  it("drops a list answer for a page the user left, and an older answer after a newer one", async () => {
    const pending: Array<{ path: string; answer: (value: unknown) => void }> = [];
    const fake = {
      executeRaw: vi.fn(
        (_method: string, params?: unknown) =>
          new Promise((resolve) => {
            pending.push({ path: (params as { path: string }).path, answer: resolve });
          })
      )
    };
    const view = renderHook(
      (props: { pageRef: string; revision: number }) =>
        useDesignComments({
          chatStore: fake as never,
          sessionId: "s1",
          pageRef: props.pageRef,
          revision: props.revision
        }),
      { initialProps: { pageRef: "artifacts/a/a.html", revision: 0 } }
    );
    view.rerender({ pageRef: "artifacts/a/b.html", revision: 0 });
    await act(async () =>
      pending[0]!.answer({ kind: "ok", result: { revision: 3, comments: [pin], send: null } })
    );
    expect(view.result.current.pins.pins, "pins of the page left").toEqual([]);

    // Two reads of b are in flight; the newer answers first and wins.
    view.rerender({ pageRef: "artifacts/a/b.html", revision: 1 });
    const [, older, newer] = pending;
    await act(async () =>
      newer!.answer({ kind: "ok", result: { revision: 5, comments: [pin], send: null } })
    );
    expect(view.result.current.pins.revision).toBe(5);
    await act(async () =>
      older!.answer({ kind: "ok", result: { revision: 4, comments: [], send: null } })
    );
    expect(view.result.current.pins.revision, "the older answer is dropped").toBe(5);
  });

  it("shows a failed read as an error, not as 'no pins', and keeps what it knows", async () => {
    let fail = false;
    const fake = {
      executeRaw: vi.fn(async () =>
        fail
          ? { kind: "ok" as const, result: { success: false, error: "Could not read the pins" } }
          : { kind: "ok" as const, result: { revision: 1, comments: [pin], send: null } }
      )
    };
    const view = renderHook(
      (props: { revision: number }) =>
        useDesignComments({
          chatStore: fake as never,
          sessionId: "s1",
          pageRef: "artifacts/a/a.html",
          revision: props.revision
        }),
      { initialProps: { revision: 0 } }
    );
    await waitFor(() => expect(view.result.current.pins.pins).toHaveLength(1));
    fail = true;
    view.rerender({ revision: 1 });
    await waitFor(() => expect(view.result.current.error).toBe("Could not read the pins"));
    expect(view.result.current.pins.pins).toHaveLength(1);
    act(() => view.result.current.dismissError());
    expect(view.result.current.error).toBeNull();
  });

  it("lists a detached pin without a marker, and numbers the attached ones", async () => {
    const lost = { ...pin, id: "cm-2", text: "Gone", detached: true };
    const fake = store([]);
    fake.executeRaw.mockImplementation(async () => ({
      kind: "ok" as const,
      result: { revision: 1, comments: [lost, pin], send: null }
    }));
    const { result } = hook(fake);
    await waitFor(() => expect(result.current.pins.pins).toHaveLength(2));
    expect([...result.current.detached]).toEqual(["cm-2"]);
    expect(result.current.markers).toEqual([
      { n: 1, selector: anchor.selector, label: anchor.label }
    ]);
  });

  it("answers false and shows the reason when the message did not go out", async () => {
    const fake = store([{ revision: 1, comments: [pin], send: { ids: ["cm-1"] } }], () => ({
      success: false,
      error: "offline",
      code: "send_failed"
    }));
    const { result } = hook(fake);
    await act(async () => {
      await result.current.add(anchor, "Bigger");
    });
    await waitFor(() => expect(result.current.pins.send?.ids).toEqual(["cm-1"]));
    let outcome = true;
    await act(async () => {
      outcome = await result.current.send();
    });
    expect(outcome).toBe(false);
    expect(result.current.error).toBe("offline");
  });
});

describe("a send that the runtime queued", () => {
  it("keeps the pin waiting until the next turn starts", async () => {
    const chatStore = store([], () => ({ ...sentAnswer(["cm-1"]), queued: true }));
    const hook = renderHook(
      ({ working }) =>
        useDesignComments({
          chatStore: chatStore as never,
          sessionId: "s1",
          pageRef: "artifacts/a.html",
          working
        }),
      { initialProps: { working: true } }
    );
    await act(async () => void (await hook.result.current.sendPin("cm-1")));
    expect([...hook.result.current.queued]).toEqual(["cm-1"]);
    hook.rerender({ working: false });
    expect([...hook.result.current.queued]).toEqual(["cm-1"]);
    hook.rerender({ working: true });
    await waitFor(() => expect(hook.result.current.queued.size).toBe(0));
  });
});
