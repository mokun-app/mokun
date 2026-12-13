// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ElementJob } from "../../app/design-element-jobs.js";
import { DesignElementTag, DesignElementTagDock } from "./DesignElementTag.js";

const fitted = { left: 0, top: 0, width: 800, height: 600 };
const placement = {
  rect: { x: 100, y: 200, width: 200, height: 40 },
  viewport: { width: 800, height: 600 },
  fitted
};
const job = (over: Partial<ElementJob> = {}): ElementJob => ({
  id: 4,
  pageKey: "s1/a.html",
  selectors: ["h1"],
  name: "Heading",
  phase: "working",
  ...over
});
const actions = () => ({ onCancel: vi.fn(), onViewBefore: vi.fn(), onUndo: vi.fn() });

describe("DesignElementTag", () => {
  it("says what Mokun is changing, with a spinner and Cancel, while the request is open", () => {
    const handlers = actions();
    render(<DesignElementTag mode="light" job={job()} actions={handlers} placement={placement} />);
    const tag = screen.getByRole("status");
    expect(within(tag).getByText("Mokun is changing Heading…")).toBeTruthy();
    expect(tag.querySelector(".cx-spinner")).not.toBeNull();
    fireEvent.click(within(tag).getByRole("button", { name: "Cancel" }));
    expect(handlers.onCancel).toHaveBeenCalledWith(4);
    expect(within(tag).queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("reads the same while the sentence runs on as a chat turn", () => {
    render(
      <DesignElementTag
        mode="light"
        job={job({ phase: "turn", name: "3 elements" })}
        actions={actions()}
        placement={placement}
      />
    );
    expect(screen.getByText("Mokun is changing 3 elements…")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
  });

  it("turns into 'Changed by Mokun' with View before and Undo for the run that wrote it", () => {
    const handlers = actions();
    render(
      <DesignElementTag
        mode="light"
        job={job({ phase: "changed", runId: "run-9" })}
        actions={handlers}
        placement={placement}
      />
    );
    expect(screen.getByText("Changed by Mokun")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "View before" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(handlers.onViewBefore).toHaveBeenCalledWith("run-9");
    expect(handlers.onUndo).toHaveBeenCalledWith("run-9");
  });

  it("sits above its element, and below it where there is no room above", () => {
    const { rerender } = render(
      <DesignElementTag mode="light" job={job()} actions={actions()} placement={placement} />
    );
    expect(Number.parseFloat(screen.getByRole("status").style.top)).toBeLessThan(200);
    rerender(
      <DesignElementTag
        mode="light"
        job={job()}
        actions={actions()}
        placement={{ ...placement, rect: { ...placement.rect, y: 2 } }}
      />
    );
    expect(Number.parseFloat(screen.getByRole("status").style.top)).toBeGreaterThan(40);
  });
});

describe("DesignElementTagDock", () => {
  it("lists the tags that have no box, each with its own Cancel, and nothing when there are none", () => {
    const handlers = actions();
    const { container, rerender } = render(
      <DesignElementTagDock
        mode="light"
        jobs={[job({ id: 1, name: "Title" }), job({ id: 2, phase: "changed", runId: "r2" })]}
        actions={handlers}
        fitted={fitted}
      />
    );
    expect(screen.getAllByRole("status")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(handlers.onCancel).toHaveBeenCalledWith(1);
    rerender(<DesignElementTagDock mode="light" jobs={[]} actions={handlers} fitted={fitted} />);
    expect(container.firstChild).toBeNull();
  });
});
