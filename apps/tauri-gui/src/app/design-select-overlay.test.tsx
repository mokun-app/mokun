// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { designPageOverlay } from "./design-select-overlay.js";
import type { ElementJob } from "./design-element-jobs.js";
import type { DesignSelect, DesignSelection } from "./use-design-select.js";

const geometry = {
  fitted: { left: 0, top: 0, width: 400, height: 300 },
  viewport: { width: 400, height: 300 }
};

function selection(intent?: "comment"): DesignSelection {
  return {
    id: 1,
    ...(intent ? { intent } : {}),
    element: {},
    elements: [],
    target: {
      anchor: {
        selector: "h1",
        label: "Heading",
        rect: { x: 4, y: 8, width: 40, height: 20 },
        viewport: { width: 400, height: 300 }
      },
      text: "Ride Vienna",
      style: {}
    }
  };
}

/** The layer over a page with `picked` selected, or a collection of `count` elements. */
function layer(
  picked: DesignSelection | null,
  collectionCount = 0,
  jobs: ElementJob[] = [],
  live: { rect: { x: number; y: number; width: number; height: number } } | null = null
) {
  const select = {
    selection: picked,
    collection: collectionCount > 0 ? { count: collectionCount, selector: "h1" } : null,
    jobs,
    outlined: picked || collectionCount > 0 ? null : (jobs.at(-1)?.selectors[0] ?? null),
    done: vi.fn(),
    quickEdit: vi.fn(),
    askInChat: vi.fn()
  } as unknown as DesignSelect;
  return designPageOverlay({
    theme: "light",
    select,
    comments: {
      pins: { pins: [] },
      add: vi.fn(async () => true),
      error: null
    } as never,
    bar: {
      edits: {} as never,
      moments: { picked: () => undefined } as never,
      live: live ? { ...live, viewport: geometry.viewport } : null,
      image: { replace: vi.fn(), setAlt: vi.fn(), busy: false }
    },
    tags: { onCancel: vi.fn(), onViewBefore: vi.fn(), onUndo: vi.fn() }
  });
}

describe("the layer over the Design page", () => {
  it("opens the comment card on a pick of Comment mode, never the selection bar", () => {
    const overlay = layer(selection("comment"));
    render(<div>{overlay?.(geometry)}</div>);
    expect(screen.getByRole("dialog", { name: /Heading/ })).toBeTruthy();
    expect(screen.queryByRole("toolbar")).toBeNull();
  });

  it("shows the selection bar for every Edit pick, whatever the page panel shows", () => {
    render(<div>{layer(selection())?.(geometry)}</div>);
    expect(screen.getByRole("toolbar", { name: /Heading/ })).toBeTruthy();
  });

  it("replaces the collect chip by a bar: the count, the sentence field and an x", () => {
    render(<div>{layer(null, 3)?.(geometry)}</div>);
    const bar = screen.getByRole("toolbar", { name: "3 elements" });
    expect(bar).toBeTruthy();
    expect(screen.getByLabelText("Mokun: what should change?")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ask in chat" })).toBeNull();
  });

  const job = (over: Partial<ElementJob> = {}): ElementJob => ({
    id: 1,
    pageKey: "s2/a.html",
    selectors: ["h1"],
    name: "Heading",
    phase: "working",
    ...over
  });
  const box = { rect: { x: 4, y: 100, width: 40, height: 20 } };

  it("keeps the selection bar of an element Mokun is changing out of sight, mounted, and shows the tag", () => {
    render(<div>{layer(selection(), 0, [job()], box)?.(geometry)}</div>);
    expect(screen.getByRole("toolbar", { hidden: true }).style.visibility).toBe("hidden");
    expect(screen.getByRole("status").getAttribute("data-job-phase")).toBe("working");
    expect(screen.getByText("Mokun is changing Heading…")).toBeTruthy();
  });

  it("shows the bar again once the change is made, with 'Changed by Mokun' on the element", () => {
    const changed = job({ phase: "changed", runId: "run-1" });
    render(<div>{layer(selection(), 0, [changed], box)?.(geometry)}</div>);
    expect(screen.getByRole("toolbar").style.visibility).not.toBe("hidden");
    expect(screen.getByText("Changed by Mokun")).toBeTruthy();
  });

  it("stands the tag of an element with nothing picked on its box, with no bar", () => {
    const overlay = layer(null, 0, [job({ phase: "changed", runId: "r" })], box);
    render(<div>{overlay?.(geometry)}</div>);
    expect(screen.queryByRole("toolbar")).toBeNull();
    expect(screen.getByText("Changed by Mokun")).toBeTruthy();
  });

  it("lists the tag of another element at the foot of the page while something else is picked", () => {
    const other = job({ selectors: [".footer"], name: "Footer" });
    render(<div>{layer(selection(), 0, [other], box)?.(geometry)}</div>);
    expect(screen.getByRole("toolbar").style.visibility).not.toBe("hidden");
    expect(screen.getByText("Mokun is changing Footer…")).toBeTruthy();
  });

  it("draws nothing without a pick or a job", () => {
    expect(layer(null)).toBeNull();
  });
});
