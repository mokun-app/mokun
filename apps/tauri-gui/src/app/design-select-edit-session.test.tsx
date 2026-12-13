// @vitest-environment jsdom
import { act, render, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DesignEdit } from "./use-design-edit.js";
import { useDesignEdit } from "./use-design-edit.js";
import { useDesignActionGate } from "./use-design-live-views.js";
import type { DesignPickedMessage } from "./use-design-frame.js";
import { useDesignSelect, type DesignSelect } from "./use-design-select.js";

const page = { sessionId: "s1", ref: "artifacts/a/a.html" };

const picked = (selector: string, label = "Heading"): DesignPickedMessage => ({
  type: "picked",
  purpose: "edit",
  element: {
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
  },
  selector,
  label,
  style: { text: "Hello", style: { color: "red" } }
});

function store() {
  const calls: Array<{ method: string; params: unknown }> = [];
  return {
    calls,
    executeRaw: vi.fn(async (method: string, params?: unknown) => {
      calls.push({ method, params });
      return { kind: "ok" as const, result: { success: true, css: "preview{}" } };
    })
  };
}

/** The Design preview's wiring: sticky select mode, editor and gate composed; a pick starts the element's edit. */
function mountSession() {
  const chatStore = store();
  const live = {} as { select: DesignSelect; edits: DesignEdit };
  function Session() {
    const select = useDesignSelect({
      chatStore: chatStore as never,
      page,
      adoptReference: vi.fn()
    });
    const edits = useDesignEdit({ chatStore: chatStore as never, page });
    useDesignActionGate(false, select, edits, { editOnPick: true });
    live.select = select;
    live.edits = edits;
    return null;
  }
  render(<Session />);
  act(() => live.select.arm(true));
  return { live, chatStore };
}

const writes = (calls: Array<{ method: string; params: unknown }>) =>
  calls.filter(
    (call) => call.method === "editDesignPage" && !(call.params as { preview?: boolean }).preview
  );

describe("selection edit session", () => {
  it("a plain click picks while the sticky mode is armed, and starts the element's edit at once", async () => {
    const { live } = mountSession();
    expect(live.select.agentMode).toBe("edit");
    expect(live.select.agentSticky).toBe(true);
    act(() => live.select.adoptPicked(picked("main > h1")));
    await waitFor(() => expect(live.edits.mode).toBe("editing"));
    expect(live.edits.target?.anchor.selector).toBe("main > h1");
  });

  it("a reselect of the same element keeps the drafts and moves the target", async () => {
    const { live, chatStore } = mountSession();
    act(() => live.select.adoptPicked(picked("main > h1")));
    await waitFor(() => expect(live.edits.mode).toBe("editing"));
    act(() => live.edits.setStyle("color", "#ff0000"));

    act(() => live.select.reselect("main > h1:nth-child(2)"));

    expect(live.edits.mode).toBe("editing");
    expect(live.edits.target?.anchor.selector).toBe("main > h1:nth-child(2)");
    expect(live.edits.hasDrafts).toBe(true);
    await waitFor(() =>
      expect(chatStore.calls).toContainEqual({
        method: "editDesignPage",
        params: {
          ref: page.ref,
          edit: {
            kind: "style",
            selector: "main > h1:nth-child(2)",
            props: { color: "#ff0000" }
          },
          preview: true
        }
      })
    );
  });

  it("a click on the empty page ends the selection, writes its drafts as one batch and keeps the mode", async () => {
    const { live, chatStore } = mountSession();
    act(() => live.select.adoptPicked(picked("main > h1")));
    await waitFor(() => expect(live.edits.mode).toBe("editing"));
    act(() => live.edits.setStyle("color", "#ff0000"));
    act(() => live.edits.setStyle("font-weight", "700"));

    act(() => live.select.deselected());

    await waitFor(() => expect(writes(chatStore.calls)).toHaveLength(1));
    expect((writes(chatStore.calls)[0]!.params as { edit: unknown }).edit).toEqual({
      kind: "style",
      selector: "main > h1",
      props: { color: "#ff0000", "font-weight": "700" }
    });
    await waitFor(() => expect(live.edits.mode).toBe("off"));
    expect(live.select.selection).toBeNull();
    expect(live.select.agentMode).toBe("edit");
  });

  it("a pick that replaces the selection writes the first element's drafts and starts the next one fresh", async () => {
    const { live, chatStore } = mountSession();
    act(() => live.select.adoptPicked(picked("main > h1")));
    await waitFor(() => expect(live.edits.mode).toBe("editing"));
    act(() => live.edits.setStyle("color", "#ff0000"));

    // No empty selection in between: the new pick lands on top of the old one.
    act(() => live.select.adoptPicked(picked("main > p", "Paragraph")));

    await waitFor(() => expect(live.edits.target?.anchor.selector).toBe("main > p"));
    expect(live.edits.hasDrafts).toBe(false);
    await waitFor(() => expect(writes(chatStore.calls)).toHaveLength(1));
    expect(
      (writes(chatStore.calls)[0]!.params as { edit: { selector: string } }).edit.selector
    ).toBe("main > h1");
  });

  it("Escape with a selection closes it and leaves the mode on; with none it leaves the key alone", async () => {
    const { live } = mountSession();
    expect(live.select.escape()).toBe(false);
    act(() => live.select.adoptPicked(picked("main > h1")));
    let closed = false;
    act(() => void (closed = live.select.escape()));
    expect(closed).toBe(true);
    expect(live.select.selection).toBeNull();
    expect(live.select.agentMode).toBe("edit");
  });

  it("is off while locked and back after: the arming decides, not a pick", () => {
    const { live } = mountSession();
    act(() => live.select.arm(false));
    expect(live.select.agentMode).toBe("none");
    act(() => live.select.adoptPicked(picked("main > h1")));
    expect(live.select.selection).toBeNull();
    act(() => live.select.arm(true));
    expect(live.select.agentMode).toBe("edit");
  });
});
