// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readBrowserPane } from "../../domain/browser-pane.js";
import { lightPalette } from "../../ui/theme/tokens.js";
import { BrowserAgentLayer } from "./BrowserAgentLayer.js";
import { BrowserTabStrip } from "./BrowserTabStrip.js";
import type { BrowserAgentControls } from "./use-browser-drive.js";

const FITTED = { left: 0, top: 0, width: 400, height: 300 };
const VIEWPORT = { width: 800, height: 600 };

function pane(over: Record<string, unknown>) {
  return readBrowserPane({ url: "https://example.com/", viewport: VIEWPORT, ...over });
}

function intent(seq: number, over: Record<string, unknown> = {}) {
  return {
    seq,
    verb: "click",
    rect: { x: 400, y: 300, width: 0, height: 0 },
    ageMs: 0,
    ...over
  };
}

function controls(): BrowserAgentControls {
  return { take: vi.fn(), release: vi.fn(), stop: vi.fn() };
}

function layer(
  state: ReturnType<typeof pane>,
  receivedAt = Date.now(),
  c: BrowserAgentControls = controls(),
  devtoolsOpen = false
) {
  return (
    <BrowserAgentLayer
      mode="dark"
      pane={state}
      receivedAt={receivedAt}
      fitted={FITTED}
      viewport={VIEWPORT}
      box={{ width: 400, height: 300 }}
      devtoolsOpen={devtoolsOpen}
      controls={c}
    />
  );
}

const cursor = (container: HTMLElement): HTMLElement | null =>
  container.querySelector<HTMLElement>("[data-agent-cursor]");

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("agent cursor", () => {
  it("lands on the intent mapped from viewport px onto the displayed frame, decoratively", () => {
    const { container } = render(layer(pane({ agentActing: true, agentIntent: intent(1) })));
    const node = cursor(container);
    expect(node?.style.transform).toBe("translate(200px, 150px)");
    expect(node?.parentElement?.getAttribute("aria-hidden")).toBe("true");
    expect(node?.textContent).toContain("Mokun");
    expect(node?.textContent).toContain("clicking");
    expect(container.querySelector(".cx-agent-ring")).not.toBeNull();
  });

  it("draws in the light palette whatever the app theme", () => {
    const { container } = render(layer(pane({ agentActing: true, agentIntent: intent(1) })));
    expect(container.querySelectorAll("svg path")[1]?.getAttribute("fill")).toBe(
      lightPalette.accentFill
    );
  });

  it("plays each seq once and follows the next one", () => {
    const { container, rerender } = render(
      layer(pane({ agentActing: true, agentIntent: intent(1) }))
    );
    const moved = intent(1, { rect: { x: 100, y: 100, width: 0, height: 0 } });
    rerender(layer(pane({ agentActing: true, agentIntent: moved })));
    expect(cursor(container)?.style.transform).toBe("translate(200px, 150px)");
    rerender(layer(pane({ agentActing: true, agentIntent: { ...moved, seq: 2 } })));
    expect(cursor(container)?.style.transform).toBe("translate(50px, 50px)");
  });

  it("skips an intent that is stale by the runtime's age", () => {
    const { container } = render(
      layer(pane({ agentActing: true, agentIntent: intent(1, { ageMs: 6000 }) }))
    );
    expect(cursor(container)).toBeNull();
  });

  it("jumps without ring or blinking under reduced motion", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce") }));
    const { container, rerender } = render(
      layer(pane({ agentActing: true, agentIntent: intent(1) }))
    );
    rerender(
      layer(
        pane({
          agentActing: true,
          agentIntent: intent(2, { rect: { x: 10, y: 10, width: 0, height: 0 } })
        })
      )
    );
    expect(container.querySelector(".cx-agent-ring")).toBeNull();
    expect(container.querySelector(".cx-agent-blink")).toBeNull();
    expect(cursor(container)?.style.transition).toBe("none");
  });

  it("blinks the caret while the agent acts and glides to a later target", () => {
    const { container, rerender } = render(
      layer(pane({ agentActing: true, agentIntent: intent(1) }))
    );
    expect(container.querySelector(".cx-agent-blink")).not.toBeNull();
    rerender(
      layer(
        pane({
          agentActing: true,
          agentIntent: intent(2, { rect: { x: 10, y: 10, width: 0, height: 0 } })
        })
      )
    );
    expect(cursor(container)?.style.transition).toContain("cubic-bezier(0.2, 0.8, 0.2, 1)");
  });

  it("fades out 1.5 s after the agent went idle", () => {
    vi.useFakeTimers();
    const { container } = render(layer(pane({ agentActing: false, agentIntent: intent(1) })));
    expect(cursor(container)?.parentElement?.style.opacity).toBe("1");
    act(() => {
      vi.advanceTimersByTime(1600);
    });
    expect(cursor(container)?.parentElement?.style.opacity).toBe("0");
  });

  it("parks semi-transparent over a field it types into, and frames the target", () => {
    const { container } = render(
      layer(
        pane({
          agentActing: true,
          agentIntent: intent(1, { verb: "type", rect: { x: 100, y: 100, width: 200, height: 40 } })
        })
      )
    );
    expect(cursor(container)?.style.opacity).toBe("0.55");
    const frame = container.querySelector<HTMLElement>(".cx-fade-in");
    expect(frame?.style.width).toBe("106px");
  });

  it("turns grey and says paused while the user drives", () => {
    const { container } = render(
      layer(pane({ agentActing: true, userDriving: true, agentIntent: intent(1) }))
    );
    expect(cursor(container)?.textContent).toContain("paused");
    expect(container.querySelectorAll("svg path")[1]?.getAttribute("fill")).toBe(
      lightPalette.inkMuted
    );
  });
});

describe("agent dock", () => {
  it("names the action and offers Take control and Stop while the agent acts", () => {
    const c = controls();
    render(
      layer(
        pane({
          agentActing: true,
          lastAction: { actor: "agent", label: "Clicked “Buy”", at: 1, ageMs: 10 }
        }),
        Date.now(),
        c
      )
    );
    expect(screen.getAllByText("Mokun is controlling the page").length).toBeGreaterThan(0);
    expect(screen.getByText("Clicked “Buy”")).toBeTruthy();
    expect(screen.queryByText(/Step/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Take control of the page/ }));
    expect(c.take).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Stop the agent and take over" }));
    expect(c.stop).toHaveBeenCalled();
  });

  it("counts steps only where the runtime knows the total", () => {
    render(
      layer(
        pane({
          agentActing: true,
          agentIntent: intent(1, { step: { index: 2, total: 5 } }),
          lastAction: { actor: "agent", label: "Typed", at: 1, ageMs: 10 }
        })
      )
    );
    expect(screen.getByText("Step 2/5 · Typed")).toBeTruthy();
  });

  it("hands the page back with Continue while the user drives", () => {
    const c = controls();
    render(layer(pane({ userDriving: true }), Date.now(), c));
    expect(screen.getAllByText("You are controlling the page").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /Take control/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Hand the page back/ }));
    expect(c.release).toHaveBeenCalled();
  });

  it("is absent while nobody drives, and announces politely", () => {
    const { container } = render(layer(pane({})));
    expect(container.querySelector("[data-agent-dock]")).toBeNull();
    expect(container.querySelector('[aria-live="polite"]')).not.toBeNull();
  });

  it("moves to the top over the target and above an open drawer", () => {
    const { container, rerender } = render(
      layer(
        pane({
          agentActing: true,
          agentIntent: intent(1, { rect: { x: 400, y: 560, width: 0, height: 0 } })
        })
      )
    );
    expect(container.querySelector("[data-agent-dock]")?.getAttribute("data-agent-dock")).toBe(
      "top"
    );
    rerender(layer(pane({ agentActing: true }), Date.now(), controls(), true));
    const dock = container.querySelector<HTMLElement>("[data-agent-dock]");
    expect(dock?.getAttribute("data-agent-dock")).toBe("bottom");
    expect(dock?.style.bottom).toBe("198px");
  });
});

describe("agent tab badge", () => {
  it("marks only the tab the agent works in", () => {
    const tab = (id: string) => ({ id, title: id, url: "", active: id === "a", crashed: false });
    const { container } = render(
      <BrowserTabStrip
        mode="light"
        tabs={[tab("a"), tab("b")]}
        agentTabId="b"
        onSelect={() => {}}
        onClose={() => {}}
        onNewTab={() => {}}
      />
    );
    const badges = container.querySelectorAll("[data-agent-badge]");
    expect(badges).toHaveLength(1);
    expect(badges[0]?.closest("[data-tab-id]")?.getAttribute("data-tab-id")).toBe("b");
  });
});
