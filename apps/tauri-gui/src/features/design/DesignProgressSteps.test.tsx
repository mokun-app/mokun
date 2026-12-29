// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { applyLiveTurnDelta } from "@mokun/runtime/ipc/browser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readWireLiveTurnDelta } from "../../application/chat-stream-deltas.js";
import { readDesignStage, type DesignStage } from "../../domain/design-progress.js";
import { DesignPreviewPane, type DesignGeneratingFacts } from "./DesignPreviewPane.js";

const base = {
  mode: "light" as const,
  bar: null,
  previewContent: null,
  error: null,
  expanded: false,
  onToggleExpanded: vi.fn()
};

const frame = {
  src: `mokun-design://localhost/${"d".repeat(32)}/artifacts/a/index.html?r=0`,
  title: "Landing",
  device: "fit" as const,
  zoom: "fit" as const,
  picking: false,
  drafting: true,
  onAgentMessage: vi.fn(),
  onPoster: vi.fn()
};

function facts(progress: DesignStage | null): DesignGeneratingFacts {
  return {
    working: true,
    step: "Writing index.html",
    startedAt: Date.now() - 65_000,
    progress,
    chars: null,
    source: null
  };
}

/** jsdom lays nothing out: give the stage a size so it draws its caption. */
class SizedObserver {
  constructor(private readonly measure: () => void) {}
  observe(): void {
    this.measure();
  }
  disconnect(): void {}
}

function sizeElements(): void {
  vi.stubGlobal("ResizeObserver", SizedObserver);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
}

/** The page agent's `ready` and paint report: the frame has the page on screen. */
async function pageComesUp(container: HTMLElement): Promise<void> {
  const page = container.querySelector("iframe")!;
  const says = (message: Record<string, unknown>): void => {
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { mokunDesignPreview: message },
          source: page.contentWindow
        })
      );
    });
  };
  says({
    type: "ready",
    url: frame.src,
    title: "Landing",
    scroll: { x: 0, y: 0 },
    viewport: { width: 800, height: 600 }
  });
  says({ type: "paint", state: "complete", visible: 2, text: 40 });
  await waitFor(() => expect(page.style.opacity).toBe(""));
}

const states = (testId: string): string[] =>
  [...screen.getByTestId(testId).querySelectorAll("[data-state]")].map((node) =>
    node.getAttribute("data-state")!
  );

/** What each status region says, the stage's own label included. */
const statusTexts = (): string[] =>
  screen.getAllByRole("status").map((node) => node.getAttribute("aria-label") ?? node.textContent!);

describe("design progress steps", () => {
  beforeEach(sizeElements);
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("shows the three steps, the live line and the elapsed time before the page is up", () => {
    render(
      <DesignPreviewPane
        {...base}
        frame={null}
        generating={facts({ stage: "prepare", change: false })}
      />
    );
    expect(states("design-progress")).toEqual(["running", "next", "next"]);
    expect(screen.getByTestId("design-progress").textContent).toContain("Writing index.html");
    expect(screen.getByTestId("design-progress").textContent).toContain("1:05");
    expect(screen.getByText("You can do something else. Mokun keeps working.")).toBeTruthy();
    expect(statusTexts()).toContain("Getting ready");
    expect(statusTexts()).not.toContain("Working: Writing index.html");
  });

  it("names a change, ticks what is done and drops the leave hint after preparing", () => {
    render(
      <DesignPreviewPane
        {...base}
        frame={null}
        generating={facts({ stage: "check", change: true })}
      />
    );
    expect(states("design-progress")).toEqual(["done", "done", "running"]);
    expect(screen.getByText("Changing the page")).toBeTruthy();
    expect(screen.queryByText("You can do something else. Mokun keeps working.")).toBeNull();
    expect(statusTexts()).toContain("Checking it");
    expect(statusTexts()).not.toContain("Working: Writing index.html");
  });

  it("stands above the page in small once it is up, in place of the drafting badge", async () => {
    const view = render(
      <DesignPreviewPane
        {...base}
        frame={frame}
        generating={facts({ stage: "write", change: false })}
      />
    );
    await pageComesUp(view.container);
    expect(states("design-progress-strip")).toEqual(["done", "running", "next"]);
    expect(screen.getByTestId("design-progress-strip").textContent).toContain("Building the page");
    expect(screen.queryByText("Drafting…")).toBeNull();
    view.rerender(
      <DesignPreviewPane {...base} frame={frame} generating={{ ...facts(null), working: false }} />
    );
    expect(screen.queryByTestId("design-progress-strip")).toBeNull();
  });

  it("keeps the line alone and the drafting badge when the runtime names no step", async () => {
    const view = render(<DesignPreviewPane {...base} frame={frame} generating={facts(null)} />);
    await pageComesUp(view.container);
    expect(screen.queryByTestId("design-progress-strip")).toBeNull();
    expect(screen.getByText("Drafting…")).toBeTruthy();
  });

  it("reads the step a live-turn delta carries and forgets it with the turn", () => {
    const delta = readWireLiveTurnDelta({
      turnId: "t1",
      upsertSteps: [],
      designStage: { stage: "write", change: true }
    });
    const turn = applyLiveTurnDelta(null, delta!);
    expect(readDesignStage(turn)).toEqual({ stage: "write", change: true });
    const cleared = readWireLiveTurnDelta({ turnId: "t1", upsertSteps: [], designStage: null });
    expect(readDesignStage(applyLiveTurnDelta(turn, cleared!))).toBeNull();
    expect(readDesignStage(null)).toBeNull();
  });
});
