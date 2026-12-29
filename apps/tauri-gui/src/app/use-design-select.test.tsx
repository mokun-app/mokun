// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DesignPickedMessage } from "./use-design-frame.js";
import { useDesignSelect } from "./use-design-select.js";

const element = {
  tag: "h1",
  classes: [],
  attributes: {},
  text: "Hello",
  textTruncated: false,
  html: "<h1>Hello</h1>",
  htmlTruncated: false,
  rect: { x: 4, y: 8, width: 10, height: 10 },
  viewport: { width: 100, height: 100 },
  shadow: false,
  path: []
};

const picked = (overrides: Partial<DesignPickedMessage> = {}): DesignPickedMessage => ({
  type: "picked",
  purpose: "edit",
  element,
  selector: "h1",
  label: "Heading",
  style: { text: "Hello", style: { color: "red" } },
  ...overrides
});

const { style: _style, ...forged } = picked();

const page = { sessionId: "s2", ref: "artifacts/a/a.html" };

/** A pick asks the runtime whether the element can be changed (`use-design-element-reach`); it can here. */
const REACHABLE = { kind: "ok" as const, result: { success: true } };
const asksReach = (method: string): boolean => method === "editDesignPage";

function store() {
  const calls: Array<{ method: string; params: unknown; options: unknown }> = [];
  return {
    calls,
    executeRaw: vi.fn(async (method: string, params?: unknown, options?: unknown) => {
      if (asksReach(method)) return REACHABLE;
      calls.push({ method, params, options });
      return { kind: "ok" as const, result: { success: true, attachment: { id: "ref-1" } } };
    })
  };
}

describe("useDesignSelect", () => {
  it("says why a pick was refused, keeps picking, and forgets it on the next pick", () => {
    const fake = store();
    const { result } = renderHook(() =>
      useDesignSelect({ chatStore: fake as never, page, adoptReference: vi.fn() })
    );
    act(() => result.current.refuse("shadow"));
    expect(result.current.refusal, "nothing is picking yet").toBeNull();
    act(() => result.current.start("comment"));
    act(() => result.current.refuse("shadow"));
    expect(result.current.refusal).toBe("shadow");
    expect(result.current.picking).toBe(true);
    act(() => result.current.adoptPicked(picked()));
    expect(result.current.refusal).toBeNull();
    act(() => result.current.done());
    act(() => result.current.start("comment"));
    act(() => result.current.refuse("frame"));
    act(() => result.current.dismissRefusal());
    expect(result.current.refusal).toBeNull();
  });

  it("picks in the frame, then hands the element facts to the runtime as a composer reference", async () => {
    const fake = store();
    const adoptReference = vi.fn(() => ({ ok: true as const }));
    const { result } = renderHook(() =>
      useDesignSelect({ chatStore: fake as never, page, adoptReference })
    );
    expect(result.current.agentMode).toBe("none");
    act(() => result.current.start("comment"));
    // Every pick is an edit pick: the card's edit view needs text and style.
    expect(result.current.agentMode).toBe("edit");
    act(() => result.current.adoptPicked(picked()));
    expect(result.current.agentMode).toBe("none");
    expect(result.current.selection).toMatchObject({
      target: {
        anchor: {
          selector: "h1",
          label: "Heading",
          rect: element.rect,
          viewport: element.viewport
        },
        text: "Hello",
        style: { color: "red" }
      }
    });

    let reason: string | null = "unset";
    await act(async () => {
      reason = await result.current.askInChat();
    });
    expect(reason).toBeNull();
    expect(fake.calls).toEqual([
      {
        method: "admitDesignElementReference",
        params: { ref: page.ref, element, elements: [element], selector: "h1", label: "Heading" },
        options: { sessionId: "s2" }
      }
    ]);
    expect(adoptReference).toHaveBeenCalledWith({ success: true, attachment: { id: "ref-1" } });
    expect(result.current.selection).toBeNull();
  });

  it("shows the page's own chat before the chip is adopted, and adopts nothing for a page left meanwhile", async () => {
    const order: string[] = [];
    const fake = store();
    const adoptReference = vi.fn(() => {
      order.push("adopt");
      return { ok: true as const };
    });
    const focusChat = vi.fn(async (id: string) => {
      order.push(`focus:${id}`);
    });
    const { result, rerender } = renderHook(
      (props: { page: { sessionId: string; ref: string } }) =>
        useDesignSelect({ chatStore: fake as never, page: props.page, adoptReference, focusChat }),
      { initialProps: { page } }
    );
    act(() => result.current.start("comment"));
    act(() => result.current.adoptPicked(picked()));
    await act(async () => {
      await result.current.askInChat();
    });
    expect(order).toEqual(["focus:s2", "adopt"]);

    act(() => result.current.start("comment"));
    act(() => result.current.adoptPicked(picked()));
    let pending: Promise<string | null> = Promise.resolve(null);
    act(() => {
      pending = result.current.askInChat();
    });
    rerender({ page: { sessionId: "s2", ref: "artifacts/b/b.html" } });
    await act(async () => {
      await pending;
    });
    expect(
      adoptReference,
      "the chip belongs to the page it was admitted for"
    ).toHaveBeenCalledTimes(1);
  });

  it("ignores a pick nobody asked for and reads a forged box as zeros", () => {
    const { result } = renderHook(() =>
      useDesignSelect({ chatStore: store() as never, page, adoptReference: vi.fn() })
    );
    act(() => result.current.adoptPicked(picked()));
    expect(result.current.selection).toBeNull();
    act(() => result.current.start("comment"));
    act(() => result.current.adoptPicked({ ...forged, element: { tag: "p" } as never }));
    expect(result.current.selection?.target).toEqual({
      anchor: {
        selector: "h1",
        label: "Heading",
        rect: { x: 0, y: 0, width: 0, height: 0 },
        viewport: { width: 0, height: 0 }
      },
      style: {}
    });
  });

  it("Escape closes one layer at a time; Comment and Edit pick again after a card", () => {
    const { result } = renderHook(() =>
      useDesignSelect({ chatStore: store() as never, page, adoptReference: vi.fn() })
    );
    let spent = false;
    act(() => {
      spent = result.current.escape();
    });
    expect(spent, "no mode: the key is someone else's").toBe(false);

    act(() => result.current.start("comment"));
    act(() => {
      spent = result.current.escape();
    });
    expect(spent).toBe(true);
    expect(result.current.picking).toBe(false);
    expect(result.current.intent).toBeNull();

    act(() => result.current.start("comment"));
    act(() => result.current.adoptPicked(picked()));
    act(() => {
      spent = result.current.escape();
    });
    expect(spent).toBe(true);
    expect(result.current.selection, "the card closed first").toBeNull();
    expect(result.current.picking, "comment mode keeps picking").toBe(true);
    expect(result.current.intent).toBe("comment");
    act(() => {
      spent = result.current.escape();
    });
    expect(spent).toBe(true);
    expect(result.current.intent).toBeNull();
  });

  it("the plain tool picks with no verb armed and Escape ends it", () => {
    const { result } = renderHook(() =>
      useDesignSelect({ chatStore: store() as never, page, adoptReference: vi.fn() })
    );
    act(() => result.current.start(null));
    expect(result.current.picking).toBe(true);
    expect(result.current.intent).toBeNull();
    act(() => result.current.adoptPicked(picked()));
    expect(result.current.selection).not.toBeNull();
    act(() => result.current.done());
    expect(result.current.picking, "a plain pick does not arm the next one").toBe(false);
    act(() => result.current.start(null));
    let spent = false;
    act(() => {
      spent = result.current.escape();
    });
    expect(spent).toBe(true);
    expect(result.current.picking).toBe(false);
  });

  it("the sticky mode stays armed after a card is done; Ask in chat does not", async () => {
    const adoptReference = vi.fn(() => ({ ok: true as const }));
    const { result } = renderHook(() =>
      useDesignSelect({ chatStore: store() as never, page, adoptReference })
    );
    act(() => result.current.start("comment"));
    act(() => result.current.adoptPicked(picked()));
    act(() => result.current.done());
    expect(result.current.selection).toBeNull();
    expect(result.current.picking).toBe(true);
    expect(result.current.intent).toBe("comment");
    act(() => result.current.adoptPicked(picked()));
    await act(async () => {
      await result.current.askInChat();
    });
    expect(result.current.picking, "a reference is one-shot").toBe(false);
    expect(result.current.intent).toBeNull();
  });

  it("a page switch ends the mode", () => {
    const { result, rerender } = renderHook(
      ({ shown }) =>
        useDesignSelect({ chatStore: store() as never, page: shown, adoptReference: vi.fn() }),
      { initialProps: { shown: page } }
    );
    act(() => result.current.start("comment"));
    rerender({ shown: { sessionId: "s2", ref: "artifacts/a/b.html" } });
    expect(result.current.picking).toBe(false);
    expect(result.current.intent).toBeNull();
  });

  describe("collecting several elements", () => {
    const second = {
      ...element,
      tag: "p",
      text: "World",
      rect: { x: 4, y: 30, width: 10, height: 10 }
    };
    const collected = (...elements: Array<typeof element>): DesignPickedMessage =>
      picked({ elements: elements as never, collecting: true });
    const replaced = (...elements: Array<typeof element>): DesignPickedMessage =>
      picked({ elements: elements as never });

    it("keeps the mode on, counts the elements and shows no card while the agent collects", () => {
      const { result } = renderHook(() =>
        useDesignSelect({ chatStore: store() as never, page, adoptReference: vi.fn() })
      );
      act(() => result.current.start("comment"));
      act(() => result.current.adoptPicked(collected(element)));
      expect(result.current.collection).toEqual({ count: 1, selector: "h1" });
      expect(result.current.selection).toBeNull();
      expect(result.current.agentMode, "the agent keeps collecting").toBe("edit");
      act(() => result.current.adoptPicked(collected(element, second)));
      expect(result.current.collection).toEqual({ count: 2, selector: "h1" });
      // A plain click replaces the selection and ends the mode: a finished single pick, the card opens.
      act(() => result.current.adoptPicked(replaced(second)));
      expect(result.current.collection).toBeNull();
      expect(result.current.selection?.elements).toEqual([second]);
      expect(result.current.agentMode).toBe("none");
    });

    it("hands all elements over as one reference, with what the viewer shows, and ends the mode", async () => {
      const fake = store();
      const adoptReference = vi.fn(() => ({ ok: true as const }));
      const view = { slide: { index: 3, total: 9 } };
      const { result } = renderHook(() =>
        useDesignSelect({
          chatStore: fake as never,
          page,
          adoptReference,
          readView: () => view
        })
      );
      act(() => result.current.start("comment"));
      act(() => result.current.adoptPicked(collected(element)));
      act(() => result.current.adoptPicked(collected(element, second)));
      const epoch = result.current.syncEpoch;
      await act(async () => {
        await result.current.askInChat();
      });
      expect(fake.calls).toEqual([
        {
          method: "admitDesignElementReference",
          params: {
            ref: page.ref,
            element,
            elements: [element, second],
            selector: "h1",
            label: "Heading",
            view
          },
          options: { sessionId: "s2" }
        }
      ]);
      expect(adoptReference).toHaveBeenCalledOnce();
      expect(result.current.collection).toBeNull();
      expect(result.current.picking).toBe(false);
      expect(result.current.syncEpoch, "the page agent's selection goes too").toBeGreaterThan(
        epoch
      );
    });

    it("sends a single pick's elements as received, with the view when the viewer shows one", async () => {
      const fake = store();
      const view = { device: { name: "phone", width: 390, height: 844 } };
      const { result } = renderHook(() =>
        useDesignSelect({
          chatStore: fake as never,
          page,
          adoptReference: vi.fn(() => ({ ok: true as const })),
          readView: () => view
        })
      );
      act(() => result.current.start("comment"));
      act(() => result.current.adoptPicked(picked()));
      await act(async () => {
        await result.current.askInChat();
      });
      expect(fake.calls[0]?.params).toMatchObject({ elements: [element], view });
    });

    it("Escape drops the collection, keeps the armed verb picking and sets the agent again", () => {
      const { result } = renderHook(() =>
        useDesignSelect({ chatStore: store() as never, page, adoptReference: vi.fn() })
      );
      act(() => result.current.start("comment"));
      act(() => result.current.adoptPicked(collected(element, second)));
      const epoch = result.current.syncEpoch;
      let spent = false;
      act(() => {
        spent = result.current.escape();
      });
      expect(spent).toBe(true);
      expect(result.current.collection).toBeNull();
      expect(result.current.picking).toBe(true);
      expect(result.current.syncEpoch).toBeGreaterThan(epoch);
    });

    it("an emptied selection leaves the chip and keeps picking", () => {
      const { result } = renderHook(() =>
        useDesignSelect({ chatStore: store() as never, page, adoptReference: vi.fn() })
      );
      act(() => result.current.start("comment"));
      act(() => result.current.adoptPicked(collected(element)));
      act(() => result.current.selectionEmptied());
      expect(result.current.collection).toBeNull();
      expect(result.current.picking).toBe(true);
    });

    it("takes a modifier-click for a single pick where collecting is off", () => {
      const { result } = renderHook(() =>
        useDesignSelect({
          chatStore: store() as never,
          page,
          adoptReference: vi.fn(),
          collect: false
        })
      );
      act(() => result.current.start("comment"));
      act(() => result.current.adoptPicked(collected(element)));
      expect(result.current.collection).toBeNull();
      expect(result.current.selection).not.toBeNull();
      expect(result.current.agentMode).toBe("none");
    });
  });
});

describe("useDesignSelect image picks", () => {
  const image = {
    selector: "figure img",
    src: "images/station.jpg",
    currentSrc: "http://x/images/station.jpg",
    alt: "A station",
    objectFit: "cover",
    srcset: false,
    inPicture: true
  };

  it("carries the image facts into the pick and addresses the image itself when a picture was clicked", () => {
    const fake = store();
    const { result } = renderHook(() =>
      useDesignSelect({ chatStore: fake as never, page, adoptReference: vi.fn() })
    );
    act(() => result.current.start("comment"));
    act(() => result.current.adoptPicked(picked({ selector: "figure picture", image })));
    const target = result.current.selection?.target;
    expect(target?.anchor.selector).toBe("figure img");
    expect(target?.image).toEqual({
      selector: "figure img",
      src: "images/station.jpg",
      alt: "A station",
      objectFit: "cover"
    });
  });

  it("leaves a pick without image facts a plain element, and an image with no alt attribute without one", () => {
    const fake = store();
    const { result } = renderHook(() =>
      useDesignSelect({ chatStore: fake as never, page, adoptReference: vi.fn() })
    );
    act(() => result.current.start("comment"));
    act(() => result.current.adoptPicked(picked()));
    expect(result.current.selection?.target.image).toBeUndefined();
    act(() => result.current.done());
    act(() => result.current.adoptPicked(picked({ image: { ...image, alt: undefined as never } })));
    expect(result.current.selection?.target.image).not.toHaveProperty("alt");
  });
});

describe("useDesignSelect quick edit", () => {
  function quickStore(answer: unknown) {
    const calls: Array<{ method: string; params: unknown; options: unknown }> = [];
    return {
      calls,
      executeRaw: vi.fn(async (method: string, params?: unknown, options?: unknown) => {
        if (asksReach(method)) return REACHABLE;
        calls.push({ method, params, options });
        return { kind: "ok" as const, result: answer };
      })
    };
  }

  it("sends the selection and the sentence to the fast lane in the page's chat, and says what it did", async () => {
    const fake = quickStore({
      success: true,
      fellBack: false,
      edits: 1,
      queued: false,
      runId: "run-9"
    });
    const focusChat = vi.fn(async () => undefined);
    const readView = () => ({ device: { name: "mobile" } });
    const { result } = renderHook(() =>
      useDesignSelect({
        chatStore: fake as never,
        page,
        adoptReference: vi.fn(),
        focusChat,
        readView
      })
    );
    act(() => result.current.start("comment"));
    act(() => result.current.adoptPicked(picked()));
    let reason: string | null = "unset";
    await act(async () => {
      reason = await result.current.quickEdit("  make it bolder ");
    });
    expect(reason).toBeNull();
    expect(focusChat).toHaveBeenCalledWith("s2");
    expect(fake.calls[0]).toEqual({
      method: "requestDesignAction",
      params: {
        kind: "quickEdit",
        ref: page.ref,
        elements: [element],
        message: "make it bolder",
        surface: "design",
        clientMessageId: expect.any(String),
        view: { device: { name: "mobile" } }
      },
      options: { sessionId: "s2", signal: expect.any(AbortSignal) }
    });
    expect(result.current.jobs, "the element carries what Mokun changed").toEqual([
      expect.objectContaining({
        phase: "changed",
        runId: "run-9",
        selectors: ["h1"],
        name: "Heading"
      })
    ]);
    expect(result.current.notice, "the tag says it, not a line").toBeNull();
    expect(result.current.selection, "the card closes").toBeNull();
    expect(result.current.outlined, "the page keeps the element outlined for its tag").toBe("h1");
  });

  it("says 'Change applied.' when an older runtime wrote the page without naming the run", async () => {
    const fake = quickStore({ success: true, fellBack: false, edits: 1 });
    const { result } = renderHook(() =>
      useDesignSelect({ chatStore: fake as never, page, adoptReference: vi.fn() })
    );
    act(() => result.current.start("comment"));
    act(() => result.current.adoptPicked(picked()));
    await act(async () => {
      await result.current.quickEdit("bolder");
    });
    expect(result.current.jobs).toEqual([]);
    expect(result.current.notice).toBe("Change applied.");
  });

  it("leaves the request to the runtime when it fell back: it already sent a turn", async () => {
    const fake = quickStore({ success: true, fellBack: true, reason: "stale", queued: false });
    const { result } = renderHook(() =>
      useDesignSelect({ chatStore: fake as never, page, adoptReference: vi.fn() })
    );
    act(() => result.current.start("comment"));
    act(() => result.current.adoptPicked(picked()));
    await act(async () => {
      await result.current.quickEdit("more air");
    });
    expect(fake.calls.map((call) => call.method)).toEqual(["requestDesignAction"]);
    expect(result.current.notice).toBe("This needed a full answer, so it went to the chat.");
    expect(
      result.current.jobs.map((job) => job.phase),
      "the element carries the turn, not a change"
    ).toEqual(["turn"]);
  });

  it("keeps the selection and gives the reason when the request fails, and sends a retry under the same id", async () => {
    const fake = quickStore({ success: false, error: "Could not send." });
    const { result } = renderHook(() =>
      useDesignSelect({ chatStore: fake as never, page, adoptReference: vi.fn() })
    );
    act(() => result.current.start("comment"));
    act(() => result.current.adoptPicked(picked()));
    let reason: string | null = null;
    await act(async () => {
      reason = await result.current.quickEdit("more air");
    });
    expect(reason).toBe("Could not send.");
    expect(result.current.selection).not.toBeNull();
    expect(result.current.jobs, "a refused request leaves no tag").toEqual([]);
    await act(async () => {
      await result.current.quickEdit("more air");
    });
    const ids = fake.calls.map(
      (call) => (call.params as { clientMessageId: string }).clientMessageId
    );
    expect(ids[1]).toBe(ids[0]);
  });

  /** A store whose quick edit stays open until it is aborted or answered. */
  function openStore() {
    const calls: Array<{ params: unknown; signal: AbortSignal | undefined }> = [];
    let answer: (value: unknown) => void = () => undefined;
    return {
      calls,
      answer: (result: unknown) => answer({ kind: "ok", result }),
      executeRaw: vi.fn(
        (method: string, params?: unknown, options?: { signal?: AbortSignal }) =>
          new Promise((resolve) => {
            if (asksReach(method)) return resolve(REACHABLE);
            calls.push({ params, signal: options?.signal });
            answer = resolve;
            options?.signal?.addEventListener("abort", () =>
              resolve({ kind: "transportError", id: "x", message: "aborted" })
            );
          })
      )
    };
  }

  it("shows the element at work while the request is open, hides its bar's reason to exist, and keeps the pick", async () => {
    const fake = openStore();
    const { result } = renderHook(() =>
      useDesignSelect({ chatStore: fake as never, page, adoptReference: vi.fn() })
    );
    act(() => result.current.start("comment"));
    act(() => result.current.adoptPicked(picked()));
    let pending: Promise<string | null> = Promise.resolve(null);
    act(() => {
      pending = result.current.quickEdit("bolder");
    });
    await act(async () => undefined);
    expect(result.current.jobs).toEqual([
      expect.objectContaining({ phase: "working", selectors: ["h1"], name: "Heading" })
    ]);
    expect(result.current.selection, "the user can still pick on").not.toBeNull();
    await act(async () => {
      fake.answer({ success: true, fellBack: false, edits: 1, runId: "r1" });
      await pending;
    });
    expect(result.current.jobs[0]?.phase).toBe("changed");
  });

  it("cancels the request in flight, writes nothing, shows no failure and lets the sentence be sent again", async () => {
    const fake = openStore();
    const { result } = renderHook(() =>
      useDesignSelect({ chatStore: fake as never, page, adoptReference: vi.fn() })
    );
    act(() => result.current.start("comment"));
    act(() => result.current.adoptPicked(picked()));
    let pending: Promise<string | null> = Promise.resolve("unset");
    act(() => {
      pending = result.current.quickEdit("bolder");
    });
    await act(async () => undefined);
    const [job] = result.current.jobs;
    act(() => result.current.cancelJob(job!.id));
    let reason: string | null = "unset";
    await act(async () => {
      reason = await pending;
    });
    expect(fake.calls[0]?.signal?.aborted).toBe(true);
    expect(reason, "a cancel is no failure").toBeNull();
    expect(result.current.jobs).toEqual([]);
    expect(result.current.selection, "the bar comes back on the same pick").not.toBeNull();
    act(() => {
      void result.current.quickEdit("bolder");
    });
    await act(async () => undefined);
    const ids = fake.calls.map(
      (call) => (call.params as { clientMessageId: string }).clientMessageId
    );
    expect(ids[1], "a cancelled request is forgotten, the retry is a new one").not.toBe(ids[0]);
  });

  it("leaves a newer pick alone when the answer of an older one comes in, and ends 'Changed by Mokun' at the next pick", async () => {
    const fake = openStore();
    const { result } = renderHook(() =>
      useDesignSelect({ chatStore: fake as never, page, adoptReference: vi.fn() })
    );
    act(() => result.current.arm(true));
    act(() => result.current.adoptPicked(picked()));
    let pending: Promise<string | null> = Promise.resolve(null);
    act(() => {
      pending = result.current.quickEdit("bolder");
    });
    await act(async () => undefined);
    act(() => result.current.adoptPicked(picked({ selector: "h2", label: "Subtitle" })));
    await act(async () => {
      fake.answer({ success: true, fellBack: false, edits: 1, runId: "r1" });
      await pending;
    });
    expect(result.current.selection?.target.anchor.selector, "the user's newer pick stays").toBe(
      "h2"
    );
    expect(result.current.jobs[0]).toMatchObject({ phase: "changed", selectors: ["h1"] });
    act(() => result.current.adoptPicked(picked({ selector: "h3", label: "Heading" })));
    expect(result.current.jobs, "the next pick ends the tag").toEqual([]);
  });

  it("ends the turn a sentence became when the chat stops generating, and stops it on Cancel", async () => {
    const fake = quickStore({ success: true, fellBack: true, reason: "stale", queued: false });
    const stop = vi.fn();
    const { result, rerender } = renderHook(
      ({ working }: { working: boolean }) =>
        useDesignSelect({
          chatStore: fake as never,
          page,
          adoptReference: vi.fn(),
          turn: { working, stop }
        }),
      { initialProps: { working: false } }
    );
    act(() => result.current.start("comment"));
    act(() => result.current.adoptPicked(picked()));
    await act(async () => {
      await result.current.quickEdit("more air");
    });
    rerender({ working: true });
    expect(result.current.jobs.map((job) => job.phase)).toEqual(["turn"]);
    act(() => result.current.cancelJob(result.current.jobs[0]!.id));
    expect(stop, "Cancel is the chat's own stop").toHaveBeenCalledTimes(1);
    expect(result.current.jobs).toEqual([]);

    rerender({ working: false });
    act(() => result.current.start("comment"));
    act(() => result.current.adoptPicked(picked()));
    await act(async () => {
      await result.current.quickEdit("more air again");
    });
    expect(
      result.current.jobs.map((job) => job.phase),
      "idle chat: the turn has not begun"
    ).toEqual(["turn"]);
    rerender({ working: true });
    rerender({ working: false });
    expect(result.current.jobs, "the tag goes with the turn").toEqual([]);
  });

  it("asks nothing for an empty sentence or without a selection", async () => {
    const fake = quickStore({ success: true, fellBack: false });
    const { result } = renderHook(() =>
      useDesignSelect({ chatStore: fake as never, page, adoptReference: vi.fn() })
    );
    await act(async () => {
      await result.current.quickEdit("hello");
    });
    act(() => result.current.start("comment"));
    act(() => result.current.adoptPicked(picked()));
    await act(async () => {
      await result.current.quickEdit("   ");
    });
    expect(fake.calls).toEqual([]);
  });

  it("moves the selection to the selector a reorder left the element under", () => {
    const fake = store();
    const { result } = renderHook(() =>
      useDesignSelect({ chatStore: fake as never, page, adoptReference: vi.fn() })
    );
    act(() => result.current.start("comment"));
    act(() => result.current.adoptPicked(picked()));
    act(() => result.current.reselect("main > h1:nth-of-type(2)"));
    expect(result.current.selection?.target.anchor.selector).toBe("main > h1:nth-of-type(2)");
    expect(result.current.selection?.target.anchor.label).toBe("Heading");
  });
});

describe("useDesignSelect modes", () => {
  function armed(initial = page) {
    const fake = store();
    const hook = renderHook(
      ({ at }: { at: typeof page }) =>
        useDesignSelect({ chatStore: fake as never, page: at, adoptReference: vi.fn() }),
      { initialProps: { at: initial } }
    );
    act(() => hook.result.current.arm(true));
    return { ...hook, fake };
  }

  it("starts in Edit: the sticky pick that selects for the bar", () => {
    const { result } = armed();
    expect(result.current.mode).toBe("edit");
    expect(result.current.agentMode).toBe("edit");
    expect(result.current.agentSticky).toBe(true);
    act(() => result.current.adoptPicked(picked()));
    expect(result.current.selection?.intent).toBeUndefined();
  });

  it("Operate hands the page the pointer: no agent mode, no pick, no selection", () => {
    const { result } = armed();
    act(() => result.current.adoptPicked(picked()));
    act(() => result.current.setMode("operate"));
    expect(result.current.mode).toBe("operate");
    expect(result.current.selection).toBeNull();
    expect(result.current.agentMode).toBe("none");
    expect(result.current.agentSticky).toBe(false);
    act(() => result.current.adoptPicked(picked()));
    expect(result.current.selection).toBeNull();
    act(() => result.current.setMode("edit"));
    expect(result.current.agentMode).toBe("edit");
    expect(result.current.agentSticky).toBe(true);
  });

  it("Comment marks a pick as a comment, and keeps picking after its card is done", () => {
    const { result } = armed();
    act(() => result.current.setMode("comment"));
    expect(result.current.intent).toBe("comment");
    expect(result.current.agentMode).toBe("edit");
    act(() => result.current.adoptPicked(picked()));
    expect(result.current.selection?.intent).toBe("comment");
    act(() => result.current.done());
    expect(result.current.selection).toBeNull();
    expect(result.current.picking).toBe(true);
    expect(result.current.intent).toBe("comment");
  });

  it("changing the mode drops an edit pick and a collection, never a comment card", () => {
    const { result } = armed();
    act(() => result.current.adoptPicked(picked()));
    act(() => result.current.setMode("comment"));
    expect(result.current.selection, "the edit pick ends").toBeNull();
    act(() => result.current.adoptPicked(picked()));
    const card = result.current.selection;
    act(() => result.current.setMode("operate"));
    expect(result.current.selection, "a note being written stays").toBe(card);
    act(() => result.current.setMode("edit"));
    expect(result.current.selection).toBe(card);
    act(() => result.current.done());
    expect(result.current.picking, "no pick mode is left on behind the card").toBe(false);
  });

  it("asks nothing of the runtime when the mode changes", () => {
    const { result, fake } = armed();
    act(() => result.current.adoptPicked(picked()));
    act(() => result.current.setMode("comment"));
    act(() => result.current.setMode("operate"));
    act(() => result.current.setMode("edit"));
    expect(fake.calls).toEqual([]);
  });

  it("returns to Edit when another page is shown", () => {
    const { result, rerender } = armed();
    act(() => result.current.setMode("operate"));
    rerender({ at: { sessionId: "s2", ref: "artifacts/b/b.html" } });
    expect(result.current.mode).toBe("edit");
    expect(result.current.agentMode).toBe("edit");
  });

  it("makes Escape leave the mode alone", () => {
    const { result } = armed();
    act(() => result.current.setMode("comment"));
    expect(result.current.escape()).toBe(false);
    expect(result.current.mode).toBe("comment");
  });
});

describe("useDesignSelect provisional reference", () => {
  function armedWithChip() {
    const fake = store();
    const setProvisional = vi.fn();
    const hook = renderHook(() =>
      useDesignSelect({ chatStore: fake as never, page, adoptReference: vi.fn(), setProvisional })
    );
    act(() => hook.result.current.arm(true));
    setProvisional.mockClear();
    return { ...hook, fake, setProvisional };
  }
  const lastEntry = (setProvisional: ReturnType<typeof vi.fn>) =>
    setProvisional.mock.calls.at(-1)?.[0] as {
      key: string;
      reference: { tag: string; selector: string; name: string };
      admit: () => Promise<unknown>;
    } | null;

  it("offers an Edit pick as the chat's context, admitting nothing until the send", async () => {
    const { result, fake, setProvisional } = armedWithChip();
    act(() => result.current.adoptPicked(picked()));
    const entry = lastEntry(setProvisional);
    expect(entry?.reference).toMatchObject({ tag: "h1", selector: "h1", name: "Hello" });
    expect(fake.calls, "nothing reached the runtime").toEqual([]);
    await act(async () => void (await entry!.admit()));
    expect(fake.calls).toEqual([
      expect.objectContaining({
        method: "admitDesignElementReference",
        params: expect.objectContaining({ ref: page.ref, selector: "h1" }),
        options: { sessionId: "s2" }
      })
    ]);
  });

  it("replaces the chip by the next pick and ends it with the pick", () => {
    const { result, setProvisional } = armedWithChip();
    act(() => result.current.adoptPicked(picked()));
    const first = lastEntry(setProvisional)?.key;
    act(() => result.current.adoptPicked(picked({ selector: "h2" })));
    expect(lastEntry(setProvisional)?.key).not.toBe(first);
    act(() => result.current.done());
    expect(lastEntry(setProvisional)).toBeNull();
  });

  it("follows a collection, and a collection is one entry per change", () => {
    const { result, setProvisional } = armedWithChip();
    act(() => result.current.adoptPicked(picked({ collecting: true })));
    const one = lastEntry(setProvisional);
    expect(one?.reference.name).toBe("Hello");
    act(() =>
      result.current.adoptPicked(
        picked({ collecting: true, elements: [element, { ...element, tag: "p" }] })
      )
    );
    expect(lastEntry(setProvisional)?.key).not.toBe(one?.key);
    expect(lastEntry(setProvisional)?.reference.name).toBe("Hello +1");
  });

  it("offers none for a comment pick or in Operate mode", () => {
    const { result, setProvisional } = armedWithChip();
    act(() => result.current.setMode("comment"));
    act(() => result.current.adoptPicked(picked()));
    act(() => result.current.setMode("operate"));
    act(() => result.current.adoptPicked(picked()));
    expect(setProvisional.mock.calls.every(([entry]) => entry === null)).toBe(true);
  });
});
