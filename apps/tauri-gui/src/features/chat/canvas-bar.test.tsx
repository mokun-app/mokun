// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { MenuEntry } from "../../ui/primitives/Menu.js";
import { canvasBarParts, canvasElementTool, type CanvasBarInput } from "./canvas-bar.js";
import type { CanvasBarButton, CanvasPageButtons } from "./use-canvas-html-page.js";

const button = (id: string): CanvasBarButton => ({
  node: <span data-testid={id}>{id}</span>,
  rows: [{ kind: "item", id: `${id}-row`, label: `${id} row`, onSelect: vi.fn() }]
});

const tools = (share: boolean): CanvasPageButtons => ({
  device: button("device"),
  share: share ? button("share") : null,
  shareFollowUp: null
});

function parts(width: number | null, extra: Partial<CanvasBarInput> = {}) {
  return canvasBarParts({
    mode: "light",
    width,
    source: null,
    provenance: null,
    element: button("element"),
    tools: tools(true),
    openInDesign: vi.fn(),
    menu: { reload: vi.fn() },
    ...extra
  });
}

const ids = (entries: MenuEntry[]): string[] => entries.map((entry) => entry.id);

describe("canvasElementTool", () => {
  const input = {
    comment: null,
    ask: true,
    waiting: false,
    mode: "light",
    picking: false,
    disabled: false,
    onToggle: vi.fn()
  } as const;
  const disabledRows = (waiting: boolean) =>
    canvasElementTool({ ...input, waiting })?.rows.map(
      (row) => row.kind === "item" && row.disabled
    );

  it("holds Select disabled until the runtime named the page's kind", () => {
    expect(disabledRows(true)).toEqual([true]);
    expect(disabledRows(false)).toEqual([false]);
  });

  it("prefers the page's Comment tool, and offers none where the chat cannot ask", () => {
    const comment = button("comment");
    expect(canvasElementTool({ ...input, comment, waiting: true })).toBe(comment);
    expect(canvasElementTool({ ...input, ask: false })).toBeNull();
  });
});

describe("canvasBarParts", () => {
  it("shows every button at wide widths, in the contract's order, with Open in Design as the primary", () => {
    const bar = parts(720);
    render(<>{bar.buttons}</>);
    expect(screen.getAllByTestId(/./).map((node) => node.dataset.testid)).toEqual([
      "element",
      "device",
      "share"
    ]);
    expect(ids(bar.menu)).toEqual(["reload"]);
    expect(bar.primary).not.toBeNull();
  });

  it("folds Export first, then the device, then the element tool, into the head of the menu", () => {
    expect(ids(parts(459).menu)).toEqual(["share-row", "group-1", "reload"]);
    expect(ids(parts(419).menu)).toEqual(["device-row", "share-row", "group-1", "reload"]);
    const narrow = parts(379);
    expect(ids(narrow.menu)).toEqual([
      "element-row",
      "device-row",
      "share-row",
      "group-1",
      "reload"
    ]);
    render(<>{narrow.buttons}</>);
    expect(screen.queryAllByTestId(/./)).toHaveLength(0);
  });

  it("has no primary where the page cannot go to Design and no Export where the runtime named none", () => {
    const bar = parts(720, { openInDesign: null, tools: tools(false) });
    expect(bar.primary).toBeNull();
    render(<>{bar.buttons}</>);
    expect(screen.queryByTestId("share")).toBeNull();
  });

  it("leads with the source toggle, then the provenance chip, and keeps the chip at every width", () => {
    const onOpen = vi.fn();
    const view = {
      text: "From the design “Landing”",
      route: { kind: "design", projectId: "d-1" } as const,
      state: "from" as const
    };
    for (const width of [720, 379]) {
      const bar = parts(width, {
        source: <span data-testid="source">Source</span>,
        provenance: { view, onOpen }
      });
      const { container, unmount } = render(<>{bar.leading}</>);
      expect((container.textContent ?? "").replace(/[\uE000-\uF8FF]/g, "")).toBe(
        "SourceFrom the design “Landing”"
      );
      expect(ids(bar.menu)).not.toContain("provenance");
      unmount();
    }
    const bar = parts(720, { provenance: { view, onOpen } });
    render(<>{bar.leading}</>);
    fireEvent.click(screen.getByRole("button", { name: view.text }));
    expect(onOpen).toHaveBeenCalledWith(view.route);
  });

  it("hands the folded Export's recording-length step to the pane", () => {
    const followUp = { label: "Length", entries: [], onClose: vi.fn() };
    const withFollowUp = { ...tools(true), shareFollowUp: followUp };
    expect(parts(720, { tools: withFollowUp }).foldedFollowUp).toBeNull();
    expect(parts(400, { tools: withFollowUp }).foldedFollowUp).toBe(followUp);
  });
});
