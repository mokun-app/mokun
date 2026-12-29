// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { cssColorToHex, designTokenNumber, isTransparentColor } from "../domain/design-edit.js";
import { DESIGN_EDIT_SETTLE_MS } from "./design-edit-flush.js";
import { frameEditingProps, useDesignEdit } from "./use-design-edit.js";

const anchor = {
  selector: "h1",
  label: "Heading",
  rect: { x: 0, y: 0, width: 10, height: 10 },
  viewport: { width: 100, height: 100 }
};

function store(answers: Record<string, unknown> = {}) {
  const calls: Array<{ method: string; params: unknown; options?: unknown }> = [];
  return {
    calls,
    executeRaw: vi.fn(async (method: string, params?: unknown, options?: unknown) => {
      calls.push({ method, params, options });
      if (method === "editDesignPage" && (params as { preview?: boolean }).preview) {
        return { kind: "ok" as const, result: { success: true, css: "h1{color:red}" } };
      }
      return { kind: "ok" as const, result: answers[method] ?? { success: true } };
    })
  };
}

describe("useDesignEdit on an image", () => {
  const image = { selector: "img.hero", src: "a.jpg", objectFit: "fill" };

  it("previews and saves the fit as a style edit of the image, and takes a written alt text as the image's own", async () => {
    const fake = store();
    const page = { sessionId: "s2", ref: "artifacts/a/a.html" };
    const { result } = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
    act(() =>
      result.current.beginEdit({ anchor: { ...anchor, selector: "img.hero" }, style: {}, image })
    );
    act(() => result.current.setStyle("object-fit", "cover"));
    await waitFor(() =>
      expect(fake.calls).toContainEqual(
        expect.objectContaining({
          params: {
            ref: page.ref,
            edit: { kind: "style", selector: "img.hero", props: { "object-fit": "cover" } },
            preview: true
          }
        })
      )
    );
    expect(result.current.styleValue("object-fit")).toBe("cover");
    act(() => result.current.patchImage({ alt: "A hero" }));
    expect(result.current.target?.image).toEqual({ ...image, alt: "A hero" });
    act(() => result.current.beginEdit({ anchor, style: {} }));
    act(() => result.current.patchImage({ alt: "ignored" }));
    expect(
      result.current.target?.image,
      "a pick that is no image has none to patch"
    ).toBeUndefined();
  });

  it("writes an image's own edits behind the flushes, against the page state it knows", async () => {
    const fake = store();
    const page = { sessionId: "s2", ref: "artifacts/a/a.html", modifiedAt: 5 };
    const { result } = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
    await act(async () => {
      await result.current.directEdit({
        kind: "attribute",
        selector: "img.hero",
        name: "alt",
        value: "A hero"
      });
    });
    expect(fake.calls.at(-1)).toEqual({
      method: "editDesignPage",
      params: {
        ref: page.ref,
        edit: { kind: "attribute", selector: "img.hero", name: "alt", value: "A hero" },
        preview: false,
        expectedModifiedAtMs: 5
      },
      options: { sessionId: "s2" }
    });
  });
});

describe("useDesignEdit", () => {
  it("edits a selected element: previews a style live and saves style then text into the page's chat", async () => {
    const fake = store();
    const page = { sessionId: "s2", ref: "artifacts/a/a.html" };
    const { result } = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
    act(() =>
      result.current.beginEdit({
        anchor,
        text: "Hello",
        style: { color: "rgb(1, 2, 3)", "font-size": "32px" }
      })
    );
    expect(result.current.mode).toBe("editing");
    expect(result.current.styleValue("font-size")).toBe("32px");

    act(() => result.current.setStyle("color", "#ff0000"));
    await waitFor(() =>
      expect(fake.calls).toContainEqual({
        method: "editDesignPage",
        params: {
          ref: page.ref,
          edit: { kind: "style", selector: "h1", props: { color: "#ff0000" } },
          preview: true
        },
        options: { sessionId: "s2" }
      })
    );
    act(() => result.current.adoptInlineText("h1", "Hi"));
    let saved = false;
    await act(async () => {
      saved = await result.current.flush();
    });
    expect(saved).toBe(true);
    const writes = fake.calls.filter(
      (call) => call.method === "editDesignPage" && !(call.params as { preview: boolean }).preview
    );
    expect(writes.map((call) => (call.params as { edit: unknown }).edit)).toEqual([
      { kind: "style", selector: "h1", props: { color: "#ff0000" } },
      { kind: "text", from: "Hello", to: "Hi", selector: "h1" }
    ]);
    expect(result.current.mode, "the session stays open after a flush").toBe("editing");
    expect(result.current.hasDrafts).toBe(false);
  });

  it("offers the page's colour tokens while editing an element, and saves a token change with it", async () => {
    const fake = store({
      getDesignPageTokens: {
        success: true,
        tokens: [{ name: "--accent", value: "#d9480f", kind: "color" }]
      }
    });
    const page = { sessionId: "s2", ref: "artifacts/a/a.html" };
    const { result } = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
    act(() => result.current.beginEdit({ anchor, style: {} }));
    await waitFor(() => expect(result.current.tokens).toHaveLength(1));
    expect(result.current.mode).toBe("editing");
    act(() => result.current.setToken("--accent", "#0055ff"));
    expect(result.current.tokenValue(result.current.tokens[0]!)).toBe("#0055ff");
    await act(async () => {
      await result.current.flush();
    });
    const writes = fake.calls.filter(
      (call) => call.method === "editDesignPage" && !(call.params as { preview: boolean }).preview
    );
    expect(writes.map((call) => (call.params as { edit: unknown }).edit)).toEqual([
      { kind: "tokens", vars: { "--accent": "#0055ff" } }
    ]);
  });

  it("takes the unflushed drafts back: the preview shows what the page has", async () => {
    const fake = store();
    const page = { sessionId: "s2", ref: "artifacts/a/a.html" };
    const { result } = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
    act(() => result.current.beginEdit({ anchor, text: "Hello", style: { "font-size": "32px" } }));
    act(() => result.current.setStyle("font-size", "24px"));
    act(() => result.current.adoptInlineText("h1", "Hi"));
    await waitFor(() => expect(result.current.previewCss).not.toBeNull());
    expect(result.current.hasDrafts).toBe(true);
    act(() => result.current.dropDrafts());
    expect(result.current.styleValue("font-size")).toBe("32px");
    expect(result.current.draftText).toBe("Hello");
    expect(result.current.hasDrafts).toBe(false);
    await waitFor(() => expect(result.current.previewCss).toBeNull());
    await act(async () => {
      expect(await result.current.flush()).toBe(true);
    });
    const writes = fake.calls.filter(
      (call) => call.method === "editDesignPage" && !(call.params as { preview: boolean }).preview
    );
    expect(writes).toEqual([]);
  });

  it("takes the text typed in the page only for the element being edited, and saves it", async () => {
    const fake = store();
    const page = { sessionId: "s2", ref: "artifacts/a/a.html" };
    const { result } = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
    act(() => result.current.adoptInlineText("h1", "ignored: nothing is being edited"));
    expect(result.current.draftText).toBe("");

    act(() => result.current.beginEdit({ anchor, text: "Hello", style: {} }));
    act(() => result.current.adoptInlineText("h2", "another element"));
    expect(result.current.draftText).toBe("Hello");
    act(() => result.current.adoptInlineText("h1", "Hello there"));
    expect(result.current.draftText).toBe("Hello there");

    await act(async () => {
      await result.current.flush();
    });
    const writes = fake.calls.filter(
      (call) => call.method === "editDesignPage" && !(call.params as { preview: boolean }).preview
    );
    expect(writes.map((call) => (call.params as { edit: unknown }).edit)).toEqual([
      { kind: "text", from: "Hello", to: "Hello there", selector: "h1" }
    ]);
  });

  it("ends the typing on textDone and writes the text at once, not after the settle", async () => {
    const fake = store();
    const page = { sessionId: "s2", ref: "artifacts/a/a.html" };
    const { result } = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
    act(() => result.current.beginEdit({ anchor, text: "Hello", style: {} }));
    expect(frameEditingProps(result.current).textEditing).toEqual({
      selector: "h1",
      text: "Hello"
    });
    act(() => result.current.adoptInlineText("h1", "Hello there"));
    act(() => result.current.textDone("h2"));
    expect(result.current.typingEnded, "another element's end changes nothing").toBe(false);
    act(() => result.current.textDone("h1"));
    expect(frameEditingProps(result.current).textEditing).toBeNull();
    expect(result.current.mode, "the selection stays").toBe("editing");
    const writes = (): unknown[] =>
      fake.calls
        .filter(
          (call) =>
            call.method === "editDesignPage" && !(call.params as { preview: boolean }).preview
        )
        .map((call) => (call.params as { edit: unknown }).edit);
    await waitFor(() =>
      expect(writes()).toEqual([{ kind: "text", from: "Hello", to: "Hello there", selector: "h1" }])
    );
    // Once the write is in, the element is still picked and armed again: Enter types without a click.
    await waitFor(() =>
      expect(frameEditingProps(result.current).textEditing).toEqual({
        selector: "h1",
        text: "Hello there"
      })
    );
    expect(result.current.typing).toBe(false);
    act(() => result.current.beginEdit({ anchor, text: "Hello there", style: {} }));
    expect(frameEditingProps(result.current).textEditing).not.toBeNull();
  });

  it("arms the element again at once when Enter ended a typing that changed nothing", () => {
    const fake = store();
    const page = { sessionId: "s2", ref: "artifacts/a/a.html" };
    const { result } = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
    act(() => result.current.beginEdit({ anchor, text: "Hello", style: {} }));
    act(() => result.current.textDone("h1"));
    expect(result.current.typingEnded).toBe(false);
    expect(frameEditingProps(result.current).textEditing).toEqual({
      selector: "h1",
      text: "Hello"
    });
  });

  it("knows the user is typing from the first typed change until Enter, Tab or the next pick", () => {
    const fake = store();
    const page = { sessionId: "s2", ref: "artifacts/a/a.html" };
    const { result } = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
    act(() => result.current.beginEdit({ anchor, text: "Hello", style: {} }));
    expect(result.current.typing).toBe(false);
    act(() => result.current.adoptInlineText("h1", "Hello!"));
    expect(result.current.typing).toBe(true);
    act(() => result.current.textDone("h1"));
    expect(result.current.typing).toBe(false);
    act(() => result.current.adoptInlineText("h1", "Hello!!"));
    act(() => result.current.beginEdit({ anchor, text: "Hello!!", style: {} }));
    expect(result.current.typing).toBe(false);
  });

  it("drops a live preview that lands after the session ended", async () => {
    let land: () => void = () => undefined;
    const calls: string[] = [];
    const fake = {
      executeRaw: vi.fn(async (method: string, params?: unknown) => {
        calls.push(method);
        if (method === "editDesignPage" && (params as { preview: boolean }).preview) {
          await new Promise<void>((resolve) => {
            land = resolve;
          });
          return { kind: "ok" as const, result: { success: true, css: "late{}" } };
        }
        return { kind: "ok" as const, result: { success: true } };
      })
    };
    const { result } = renderHook(() =>
      useDesignEdit({ chatStore: fake as never, page: { sessionId: "s1", ref: "a.html" } })
    );
    act(() => result.current.beginEdit({ anchor, style: {} }));
    act(() => result.current.setStyle("color", "#000000"));
    await waitFor(() => expect(calls).toContain("editDesignPage"));
    act(() => void result.current.end());
    await act(async () => {
      land();
      await Promise.resolve();
    });
    // The late answer never reaches the closed editor, nor the frame.
    expect(result.current.previewCss).toBeNull();
    expect(result.current.error).toBeNull();
    expect(result.current.mode).toBe("off");
  });

  it("shows the runtime's preview stylesheet and drops it when the session ends, without a reload", async () => {
    const fake = store({
      getDesignPageTokens: {
        success: true,
        tokens: [{ name: "--accent", value: "#d9480f", kind: "color" }]
      }
    });
    const { result } = renderHook(() =>
      useDesignEdit({
        chatStore: fake as never,
        page: { sessionId: "s1", ref: "artifacts/a/a.html" }
      })
    );
    act(() => result.current.startTweaks());
    await waitFor(() => expect(result.current.tokens.map((t) => t.name)).toEqual(["--accent"]));
    act(() => result.current.setToken("--accent", "#000000"));
    await waitFor(() => expect(result.current.previewCss).toBe("h1{color:red}"));
    act(() => result.current.dropDrafts());
    await waitFor(() => expect(result.current.previewCss).toBeNull());
    expect(result.current.hasDrafts).toBe(false);
    expect(fake.calls.map((call) => call.method)).not.toContain("browserPaneNavigate");
  });

  it("parses token numbers and css colors", () => {
    expect(designTokenNumber("16px").with(24)).toBe("24px");
    expect(designTokenNumber("1.5rem").with(2.256)).toBe("2.26rem");
    expect(designTokenNumber("0").max).toBe(1);
    expect(cssColorToHex("rgb(255, 0, 16)")).toBe("#ff0010");
    expect(cssColorToHex("#ABC")).toBe("#aabbcc");
    expect(cssColorToHex("var(--x)")).toBeNull();
    for (const clear of [
      "transparent",
      "rgba(0, 0, 0, 0)",
      "rgb(10 20 30 / 0)",
      "rgba(1,2,3,0%)"
    ]) {
      expect(isTransparentColor(clear)).toBe(true);
    }
    for (const shown of ["rgb(0, 0, 0)", "rgba(0, 0, 0, 0.5)", "#000000", "rgb(0 0 0 / 50%)"]) {
      expect(isTransparentColor(shown)).toBe(false);
    }
  });

  it("names the page state and the element it writes against, and carries each answer forward", async () => {
    const calls: Array<{ params: Record<string, unknown> }> = [];
    let clock = 100;
    const fake = {
      executeRaw: vi.fn(async (method: string, params?: unknown) => {
        if (method === "editDesignPage" && !(params as { preview: boolean }).preview) {
          calls.push({ params: params as Record<string, unknown> });
          clock += 10;
          return { kind: "ok" as const, result: { success: true, modifiedAtMs: clock } };
        }
        return { kind: "ok" as const, result: { success: true, css: "" } };
      })
    };
    const page = { sessionId: "s1", ref: "a.html", modifiedAt: 100 };
    const { result } = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
    act(() => result.current.beginEdit({ anchor, text: "Hello", style: {} }));
    act(() => result.current.setStyle("color", "#ff0000"));
    act(() => result.current.adoptInlineText("h1", "Hi"));
    await act(async () => {
      await result.current.flush();
    });
    expect(calls.map((call) => call.params.expectedModifiedAtMs)).toEqual([100, 110]);
    expect(calls[1]!.params.edit).toMatchObject({ kind: "text", selector: "h1" });
  });

  it("tells the user a changed page was not written over", async () => {
    const fake = {
      executeRaw: vi.fn(async () => ({
        kind: "ok" as const,
        result: { success: false, code: "stale", error: "stale (runtime wording)" }
      }))
    };
    const page = { sessionId: "s1", ref: "a.html", modifiedAt: 1 };
    const { result } = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
    act(() => result.current.beginEdit({ anchor, text: "Hello", style: {} }));
    act(() => result.current.adoptInlineText("h1", "Hi"));
    let saved = true;
    await act(async () => {
      saved = await result.current.flush();
    });
    expect(saved).toBe(false);
    expect(result.current.error).toMatch(/changed since you picked/);
    expect(result.current.mode, "the editor stays open").toBe("editing");
  });

  it("makes a change that names its target again on the changed page, which the frame then loads", async () => {
    const writes: Array<Record<string, unknown>> = [];
    const fake = {
      executeRaw: vi.fn(async (method: string, params?: unknown) => {
        if (method !== "editDesignPage" || (params as { preview?: boolean }).preview) {
          return { kind: "ok" as const, result: { success: true, css: "" } };
        }
        writes.push(params as Record<string, unknown>);
        return writes.length === 1
          ? {
              kind: "ok" as const,
              result: { success: false, code: "stale", error: "stale", modifiedAtMs: 500 }
            }
          : {
              kind: "ok" as const,
              result: { success: true, modifiedAtMs: 600, css: "#cta{color:red}" }
            };
      })
    };
    const page = { sessionId: "s1", ref: "a.html", modifiedAt: 100 };
    const { result } = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
    const frame = result.current.writes;
    frame.opened("s1/a.html", 100);
    frame.ready();
    act(() => result.current.beginEdit({ anchor: { ...anchor, selector: "#cta" }, style: {} }));
    act(() => result.current.setStyle("color", "#ff0000"));
    let saved = false;
    await act(async () => {
      saved = await result.current.flush();
    });
    expect(saved).toBe(true);
    expect(writes.map((write) => write.expectedModifiedAtMs)).toEqual([100, 500]);
    expect(result.current.error).toBeNull();
    expect(frame.takes("s1/a.html", 600), "the page lacks the other writer's change").toBe(false);
  });

  it("takes a refused change off the page at once", async () => {
    const fake = {
      executeRaw: vi.fn(async (_method: string, params?: unknown) =>
        (params as { preview?: boolean }).preview
          ? { kind: "ok" as const, result: { success: true, css: "h1{color:red}" } }
          : {
              kind: "ok" as const,
              result: { success: false, code: "stale", error: "stale", modifiedAtMs: 500 }
            }
      )
    };
    const page = { sessionId: "s1", ref: "a.html", modifiedAt: 100 };
    const { result } = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
    act(() => result.current.beginEdit({ anchor, style: {} }));
    act(() => result.current.setStyle("color", "#ff0000"));
    await waitFor(() => expect(result.current.previewCss).toBe("h1{color:red}"));
    await act(async () => {
      await result.current.flush();
    });
    expect(result.current.error).toMatch(/changed since you picked/);
    expect(result.current.previewCss).toBeNull();
    expect(result.current.hasDrafts).toBe(false);
  });

  it("keeps typed words when their write is refused", async () => {
    const fake = {
      executeRaw: vi.fn(async (_method: string, params?: unknown) => ({
        kind: "ok" as const,
        result: (params as { preview?: boolean }).preview
          ? { success: true, css: "" }
          : { success: false, code: "stale", error: "stale", modifiedAtMs: 500 }
      }))
    };
    const page = { sessionId: "s1", ref: "a.html", modifiedAt: 100 };
    const { result } = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
    act(() => result.current.beginEdit({ anchor, text: "Hello", style: {} }));
    act(() => result.current.adoptInlineText(anchor.selector, "Hi"));
    act(() => result.current.textDone(anchor.selector));
    await act(async () => {
      await result.current.flush();
    });
    expect(result.current.error).not.toBeNull();
    expect(result.current.hasDrafts).toBe(true);
  });

  it("keeps writing against the page state the session started with when the page is rewritten meanwhile", async () => {
    const writes: Array<Record<string, unknown>> = [];
    const fake = {
      executeRaw: vi.fn(async (method: string, params?: unknown) => {
        const request = params as { preview?: boolean };
        if (method === "editDesignPage" && !request.preview) {
          writes.push(params as Record<string, unknown>);
          return { kind: "ok" as const, result: { success: true, modifiedAtMs: 999 } };
        }
        return { kind: "ok" as const, result: { success: true, css: "" } };
      })
    };
    let page = { sessionId: "s1", ref: "a.html", modifiedAt: 100 };
    const { result, rerender } = renderHook(() =>
      useDesignEdit({ chatStore: fake as never, page })
    );
    act(() => result.current.beginEdit({ anchor, style: {} }));
    act(() => result.current.setStyle("color", "#ff0000"));
    // A run rewrites the page and the listing reports the new file state.
    page = { ...page, modifiedAt: 200 };
    rerender();
    expect(result.current.mode).toBe("editing");
    await act(async () => {
      await result.current.flush();
    });
    expect(writes[0]?.expectedModifiedAtMs).toBe(100);
  });

  it("writes a gesture of the page agent against the newest state it knows, session or not", async () => {
    const writes: Array<Record<string, unknown>> = [];
    let clock = 100;
    const fake = {
      executeRaw: vi.fn(async (method: string, params?: unknown) => {
        if (method !== "editDesignPage") return { kind: "ok" as const, result: { success: true } };
        writes.push(params as Record<string, unknown>);
        clock += 10;
        return {
          kind: "ok" as const,
          result: { success: true, css: "h1{margin:8px}", modifiedAtMs: clock }
        };
      })
    };
    let page = { sessionId: "s1", ref: "a.html", modifiedAt: 100 };
    const { result, rerender } = renderHook(() =>
      useDesignEdit({ chatStore: fake as never, page })
    );
    const gesture = { kind: "resize" as const, selector: "h1", width: "320px" };

    // No session: the page's listing, then each answer.
    let answer: unknown;
    await act(async () => {
      answer = await result.current.directEdit(gesture);
    });
    expect(answer).toMatchObject({ css: "h1{margin:8px}", modifiedAtMs: 110 });
    expect(writes[0]).toMatchObject({ edit: gesture, expectedModifiedAtMs: 100 });
    expect(writes[0]).not.toHaveProperty("preview", true);
    await act(async () => {
      await result.current.directEdit(gesture);
    });
    expect(writes[1]?.expectedModifiedAtMs, "the listing has not caught up yet").toBe(110);

    // Another user step (undo) moves the baseline for both.
    act(() => result.current.rebase(500));
    await act(async () => {
      await result.current.directEdit(gesture);
    });
    expect(writes[2]?.expectedModifiedAtMs).toBe(500);

    // Within a session the gesture moves the session's baseline like its own writes do.
    page = { ...page, modifiedAt: 520 };
    rerender();
    act(() => result.current.beginEdit({ anchor, text: "Hello", style: {} }));
    await act(async () => {
      await result.current.directEdit(gesture);
    });
    expect(writes[3]?.expectedModifiedAtMs).toBe(520);
    act(() => result.current.adoptInlineText("h1", "Hi"));
    await act(async () => {
      await result.current.flush();
    });
    expect(writes[4]?.expectedModifiedAtMs).toBe(clock - 10);
  });

  it("keeps a written style out of the draft when the text then fails", async () => {
    const writes: unknown[] = [];
    const fake = {
      executeRaw: vi.fn(async (method: string, params?: unknown) => {
        if (method !== "editDesignPage" || (params as { preview: boolean }).preview) {
          return { kind: "ok" as const, result: { success: true, css: "", tokens: [] } };
        }
        const edit = (params as { edit: { kind: string } }).edit;
        writes.push(edit.kind);
        return edit.kind === "text"
          ? {
              kind: "ok" as const,
              result: { success: false, code: "save_failed", error: "Disk full" }
            }
          : { kind: "ok" as const, result: { success: true } };
      })
    };
    const page = { sessionId: "s1", ref: "a.html" };
    const { result } = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
    act(() => result.current.beginEdit({ anchor, text: "Hello", style: { color: "blue" } }));
    act(() => result.current.setStyle("color", "#ff0000"));
    act(() => result.current.adoptInlineText("h1", "Hi"));
    await act(async () => {
      await result.current.flush();
    });
    expect(result.current.error).toBe("Part of the change was saved. Disk full");
    expect(result.current.mode).toBe("editing");
    expect(result.current.styleValue("color"), "shows what was written").toBe("#ff0000");
    await act(async () => {
      await result.current.flush();
    });
    expect(writes, "the second save retries the text only").toEqual(["style", "text", "text"]);
  });

  it("still writes a flush that finishes after the user left the page, and leaves the new page's editor alone", async () => {
    let finish: (value: unknown) => void = () => undefined;
    const fake = {
      executeRaw: vi.fn((method: string, params?: unknown) =>
        method !== "editDesignPage" || (params as { preview: boolean }).preview
          ? Promise.resolve({ kind: "ok", result: { success: true, css: "", tokens: [] } })
          : new Promise((resolve) => {
              finish = resolve;
            })
      )
    };
    const view = renderHook(
      (props: { ref: string }) =>
        useDesignEdit({ chatStore: fake as never, page: { sessionId: "s1", ref: props.ref } }),
      { initialProps: { ref: "a.html" } }
    );
    act(() => view.result.current.beginEdit({ anchor, text: "Hello", style: {} }));
    act(() => view.result.current.adoptInlineText("h1", "Hi"));
    let saved: Promise<boolean> = Promise.resolve(true);
    act(() => {
      saved = view.result.current.flush();
    });
    await waitFor(() =>
      expect(fake.executeRaw.mock.calls.some((call) => call[0] === "editDesignPage")).toBe(true)
    );
    view.rerender({ ref: "b.html" });
    act(() => view.result.current.beginEdit({ anchor, text: "Other", style: {} }));
    await act(async () => {
      finish({ kind: "ok", result: { success: true } });
      expect(await saved).toBe(true);
    });
    expect(view.result.current.mode, "the editor of the new page is not closed").toBe("editing");
  });

  it("says while the tokens load, and shows a refusal instead of 'no tokens'", async () => {
    const lands: Array<(value: unknown) => void> = [];
    const fake = {
      executeRaw: vi.fn(
        () =>
          new Promise((resolve) => {
            lands.push(resolve);
          })
      )
    };
    const page = { sessionId: "s1", ref: "a.html" };
    const { result } = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
    await act(async () => lands[0]!({ kind: "ok", result: { success: true, tokens: [] } }));
    await waitFor(() => expect(result.current.hasTokens).toBe(false));
    act(() => result.current.startTweaks());
    expect(result.current.tokensLoading).toBe(true);
    await act(async () =>
      lands[1]!({ kind: "ok", result: { success: false, error: "Could not read the page" } })
    );
    expect(result.current.tokensLoading).toBe(false);
    expect(result.current.error).toBe("Could not read the page");
  });

  describe("tweaks the page declares", () => {
    const tokens = {
      success: true,
      tokens: [
        { name: "--density", value: "1", kind: "number" },
        { name: "--accent", value: "#d9480f", kind: "color" },
        { name: "--radius", value: "8px", kind: "length" }
      ],
      tweaks: [
        {
          id: "density",
          label: "Dichte",
          kind: "range",
          var: "--density",
          min: 0.8,
          max: 1.4,
          step: 0.05,
          unit: "",
          value: 1
        },
        {
          id: "hero",
          label: "Hero",
          kind: "select",
          attribute: "data-hero",
          options: [
            { label: "Geteilt", value: "split" },
            { label: "Zentriert", value: "centered" }
          ],
          value: "split"
        },
        { id: "motion", label: "Bewegung", kind: "toggle", attribute: "data-motion", value: false }
      ]
    };

    function tweakStore(
      overrides: { write?: (edit: { kind: string; id?: string }) => unknown } = {}
    ) {
      const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
      return {
        calls,
        executeRaw: vi.fn(async (method: string, params?: unknown) => {
          const request = (params ?? {}) as Record<string, unknown>;
          calls.push({ method, params: request });
          if (method === "getDesignPageTokens") return { kind: "ok" as const, result: tokens };
          const edit = request.edit as { kind: string; id?: string; value?: unknown };
          if (request.preview === true) {
            return {
              kind: "ok" as const,
              result:
                edit.id === "hero"
                  ? { success: true, css: null, attributes: { "data-hero": String(edit.value) } }
                  : edit.id === "motion"
                    ? { success: true, css: null, attributes: { "data-motion": "on" } }
                    : { success: true, css: `:root{--${edit.id ?? edit.kind}:${edit.value ?? 0}}` }
            };
          }
          return { kind: "ok" as const, result: overrides.write?.(edit) ?? { success: true } };
        })
      };
    }

    const page = { sessionId: "s1", ref: "artifacts/a/a.html", modifiedAt: 5 };

    it("lists declared tweaks first and leaves out the raw tokens they drive", async () => {
      const fake = tweakStore();
      const { result } = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
      await waitFor(() => expect(result.current.hasTokens).toBe(true));
      act(() => result.current.startTweaks());
      await waitFor(() =>
        expect(result.current.tweaks.map((t) => t.id)).toEqual(["density", "hero", "motion"])
      );
      expect(result.current.tokens.map((token) => token.name)).toEqual(["--accent", "--radius"]);
    });

    it("offers Fine-tune for a page that declares only tweaks", async () => {
      const fake = {
        executeRaw: vi.fn(async () => ({
          kind: "ok" as const,
          result: { success: true, tokens: [], tweaks: tokens.tweaks }
        }))
      };
      const { result } = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
      await waitFor(() => expect(result.current.hasTokens).toBe(true));
    });

    it("merges the previews of every unsaved tweak: stylesheets and the whole attribute set", async () => {
      vi.useFakeTimers();
      try {
        const fake = tweakStore();
        const { result } = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
        act(() => result.current.startTweaks());
        await act(async () => {
          await vi.advanceTimersByTimeAsync(0);
        });
        act(() => result.current.setTweak("hero", "centered"));
        act(() => result.current.setTweak("motion", true));
        await act(async () => {
          await vi.advanceTimersByTimeAsync(0);
        });
        expect(result.current.previewAttributes).toEqual({
          "data-hero": "centered",
          "data-motion": "on"
        });
        // A slider waits for its last move before it asks the runtime.
        const previews = (): number =>
          fake.calls.filter(
            (call) => call.method === "editDesignPage" && call.params.preview === true
          ).length;
        const before = previews();
        act(() => result.current.setTweak("density", 1.1));
        act(() => result.current.setTweak("density", 1.2));
        act(() => result.current.setTweak("density", 1.3));
        expect(previews()).toBe(before);
        await act(async () => {
          await vi.advanceTimersByTimeAsync(300);
        });
        expect(previews()).toBe(before + 1);
        expect(result.current.previewCss).toBe(":root{--density:1.3}");
        expect(result.current.previewAttributes).toEqual({
          "data-hero": "centered",
          "data-motion": "on"
        });
        expect(result.current.tweakDraft("density")).toBe(1.3);
        act(() => result.current.dropDrafts());
        await act(async () => {
          await vi.advanceTimersByTimeAsync(0);
        });
        expect(result.current.previewCss).toBeNull();
        expect(result.current.previewAttributes).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it("saves only the tweaks that changed, against the page state each answer reports", async () => {
      const fake = tweakStore({
        write: (edit) => ({ success: true, modifiedAtMs: edit.id === "hero" ? 6 : 7 })
      });
      const { result } = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
      act(() => result.current.startTweaks());
      await waitFor(() => expect(result.current.tweaks).toHaveLength(3));
      act(() => result.current.setTweak("hero", "centered"));
      act(() => result.current.setTweak("motion", true));
      act(() => result.current.setTweak("density", 1));
      let saved = false;
      await act(async () => {
        saved = await result.current.flush();
      });
      expect(saved).toBe(true);
      const writes = fake.calls.filter(
        (call) => call.method === "editDesignPage" && call.params.preview !== true
      );
      expect(writes.map((call) => call.params.edit)).toEqual([
        { kind: "tweak", id: "hero", value: "centered" },
        { kind: "tweak", id: "motion", value: true }
      ]);
      expect(writes.map((call) => call.params.expectedModifiedAtMs)).toEqual([5, 6]);
      expect(result.current.hasDrafts).toBe(false);
    });

    it("keeps a written tweak and takes back the next one that is refused", async () => {
      const fake = tweakStore({
        write: (edit) =>
          edit.id === "motion"
            ? { success: false, code: "edit_tweak_value", error: "Not a value of Bewegung" }
            : { success: true }
      });
      const { result } = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
      act(() => result.current.startTweaks());
      await waitFor(() => expect(result.current.tweaks).toHaveLength(3));
      act(() => result.current.setTweak("hero", "centered"));
      act(() => result.current.setTweak("motion", true));
      await act(async () => {
        await result.current.flush();
      });
      expect(result.current.error).toBe("Part of the change was saved. Not a value of Bewegung");
      expect(result.current.mode).toBe("tweaking");
      // What landed is the page's own value now; the refused tweak shows what the page still has.
      const shown = (id: string) =>
        result.current.tweakDraft(id) ??
        result.current.tweaks.find((tweak) => tweak.id === id)?.value;
      await waitFor(() => expect(shown("hero")).toBe("centered"));
      expect(shown("motion")).toBe(false);
      expect(result.current.hasDrafts).toBe(false);
    });

    it("tells a page that changed meanwhile instead of writing over it", async () => {
      const fake = tweakStore({
        write: () => ({ success: false, code: "stale", error: "stale (runtime wording)" })
      });
      const { result } = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
      act(() => result.current.startTweaks());
      await waitFor(() => expect(result.current.tweaks).toHaveLength(3));
      act(() => result.current.setTweak("motion", true));
      await act(async () => {
        await result.current.flush();
      });
      expect(result.current.error).toMatch(/changed since you picked/);
      expect(result.current.mode).toBe("tweaking");
    });
  });

  describe("one save model", () => {
    const flushed = (calls: Array<{ method: string; params: unknown }>) =>
      calls.filter(
        (call) => call.method === "editDesignPage" && !(call.params as { preview: boolean }).preview
      );

    it("merges a burst of changes into one write after a quiet moment", async () => {
      vi.useFakeTimers();
      try {
        const fake = store();
        const page = { sessionId: "s2", ref: "artifacts/a/a.html" };
        const { result } = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
        act(() => result.current.beginEdit({ anchor, text: "Hello", style: {} }));
        act(() => result.current.setStyle("font-size", "33px"));
        await act(async () => {
          await vi.advanceTimersByTimeAsync(DESIGN_EDIT_SETTLE_MS - 100);
        });
        act(() => result.current.setStyle("font-size", "34px"));
        act(() => result.current.adoptInlineText("h1", "Hi"));
        await act(async () => {
          await vi.advanceTimersByTimeAsync(DESIGN_EDIT_SETTLE_MS - 100);
        });
        expect(flushed(fake.calls), "the quiet moment restarts with every change").toEqual([]);
        await act(async () => {
          await vi.advanceTimersByTimeAsync(200);
        });
        expect(flushed(fake.calls).map((call) => (call.params as { edit: unknown }).edit)).toEqual([
          { kind: "style", selector: "h1", props: { "font-size": "34px" } },
          { kind: "text", from: "Hello", to: "Hi", selector: "h1" }
        ]);
        expect(result.current.hasDrafts).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    it("keeps the controls usable while a write is on its way and writes the change made meanwhile next", async () => {
      let finish: () => void = () => undefined;
      const calls: Array<{ method: string; params: unknown }> = [];
      const fake = {
        executeRaw: vi.fn(async (method: string, params?: unknown) => {
          calls.push({ method, params });
          const preview = (params as { preview?: boolean } | undefined)?.preview;
          if (method === "editDesignPage" && preview === false && calls.length < 4) {
            await new Promise<void>((resolve) => {
              finish = resolve;
            });
          }
          return { kind: "ok" as const, result: { success: true, css: "", modifiedAtMs: 9 } };
        })
      };
      const page = { sessionId: "s2", ref: "artifacts/a/a.html" };
      const { result } = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
      act(() => result.current.beginEdit({ anchor, text: "Hello", style: {} }));
      act(() => result.current.setStyle("color", "#ff0000"));
      let first: Promise<boolean> = Promise.resolve(true);
      act(() => {
        first = result.current.flush();
      });
      await waitFor(() => expect(flushed(calls)).toHaveLength(1));
      act(() => result.current.setStyle("font-size", "40px"));
      let second: Promise<boolean> = Promise.resolve(true);
      act(() => {
        second = result.current.flush();
      });
      await act(async () => {
        finish();
        await first;
        finish();
        await second;
      });
      expect(flushed(calls).map((call) => (call.params as { edit: unknown }).edit)).toEqual([
        { kind: "style", selector: "h1", props: { color: "#ff0000" } },
        { kind: "style", selector: "h1", props: { "font-size": "40px" } }
      ]);
      expect(
        flushed(calls).map((call) => (call.params as Record<string, unknown>).expectedModifiedAtMs)
      ).toEqual([9, 9]);
    });

    it("writes the runs of an element with inline children, paired with their old text", async () => {
      const fake = store();
      const page = { sessionId: "s2", ref: "artifacts/a/a.html" };
      const { result } = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
      act(() => result.current.beginEdit({ anchor, runs: ["Ship ", "fast"], style: {} }));
      act(() => result.current.adoptInlineText("h1", "Ship faster", ["Ship ", "faster"]));
      await act(async () => {
        await result.current.flush();
      });
      expect(flushed(fake.calls).map((call) => (call.params as { edit: unknown }).edit)).toEqual([
        {
          kind: "text",
          selector: "h1",
          runs: [
            { from: "Ship ", to: "Ship " },
            { from: "fast", to: "faster" }
          ]
        }
      ]);
    });

    it("shows the runtime's refusal of a changed run structure", async () => {
      const fake = {
        calls: [] as unknown[],
        executeRaw: vi.fn(async (_method: string, params?: unknown) =>
          (params as { preview?: boolean }).preview
            ? { kind: "ok" as const, result: { success: true, css: "" } }
            : {
                kind: "ok" as const,
                result: { success: false, code: "edit_text_split", error: "The runs were split." }
              }
        )
      };
      const page = { sessionId: "s2", ref: "artifacts/a/a.html" };
      const { result } = renderHook(() => useDesignEdit({ chatStore: fake as never, page }));
      act(() => result.current.beginEdit({ anchor, runs: ["Ship ", "fast"], style: {} }));
      act(() => result.current.adoptInlineText("h1", "Ship fast!", ["Ship fast!"]));
      await act(async () => {
        expect(await result.current.flush()).toBe(false);
      });
      expect(result.current.error).toBe("The runs were split.");
      expect(result.current.hasDrafts).toBe(true);
    });

    it("writes the drafts of the element when the selection ends, to the page they belong to", async () => {
      const fake = store();
      const view = renderHook(
        (props: { ref: string }) =>
          useDesignEdit({ chatStore: fake as never, page: { sessionId: "s1", ref: props.ref } }),
        { initialProps: { ref: "a.html" } }
      );
      act(() => view.result.current.beginEdit({ anchor, text: "Hello", style: {} }));
      act(() => view.result.current.setStyle("color", "#ff0000"));
      view.rerender({ ref: "b.html" });
      await waitFor(() => expect(flushed(fake.calls)).toHaveLength(1));
      expect((flushed(fake.calls)[0]!.params as { ref: string }).ref).toBe("a.html");
      expect(view.result.current.mode).toBe("off");
    });
  });
});
