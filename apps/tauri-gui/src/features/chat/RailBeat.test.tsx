// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readChatMessage, type ChatStepView } from "../../domain/presentation.js";
import { StepDetailProvider } from "./step-detail-host.js";
import type { ToolDensity } from "./chat-appearance-prefs.js";
import { RailBeat, type BeatContext } from "./RailBeat.js";
import { beatViews } from "./rail-beat-view.js";
import { projectBeats } from "./rail-beats.js";
import { turnGroupExpansion } from "./turn-group-expansion.js";

afterEach(() => {
  cleanup();
  turnGroupExpansion.clear();
});

const step = (id: string, extra: Partial<ChatStepView> = {}): ChatStepView => ({
  id,
  kind: "tool",
  phase: "completed",
  title: "Ran",
  summary: "",
  icon: "terminal",
  ...extra
});

const thought = (id: string): ChatStepView =>
  step(id, { kind: "thinking", title: "Thought", icon: "memory" });

function renderBeat(
  steps: ChatStepView[],
  options: { density?: ToolDensity; windowed?: boolean; text?: string; live?: boolean } = {}
): HTMLElement {
  const projection = projectBeats(steps, options.live ?? false);
  const view = beatViews(projection, steps)[0]!;
  const context: BeatContext = {
    mode: "light",
    chatFontSize: 14,
    density: options.density ?? "standard",
    scope: "turn:group",
    streamNotice: undefined
  };
  return render(
    <ul>
      <RailBeat
        context={context}
        view={view}
        text={options.text ?? "weigh the two options"}
        windowed={options.windowed ?? false}
        enter={false}
      />
    </ul>
  ).container;
}

describe("RailBeat", () => {
  it("lists targets after the title and folds reads and searches into one explored chip", () => {
    const container = renderBeat([
      thought("th"),
      step("a", { title: "Read", subtitle: "a.py", icon: "read" }),
      step("b", { title: "Searched", subtitle: "beds", icon: "search" }),
      step("c", { title: "Edited", subtitle: "a.py", icon: "write", additions: 4, deletions: 1 })
    ]);
    const chips = [...container.querySelectorAll('[data-role="rail-chip"]')];
    expect(chips.map((chip) => chip.getAttribute("data-kind"))).toEqual(["explore", "tool"]);
    expect(chips[0]?.textContent).toContain("Explored");
    expect(chips[0]?.textContent).toContain("a.py, beds");
    expect(chips[1]?.textContent).toContain("Edited");
    expect(chips[1]?.textContent).toContain("+4");
  });

  it("draws a running chip in its running form inside the beat of its thought", () => {
    const container = renderBeat(
      [thought("th"), step("a", { phase: "running", title: "Running tests" })],
      { live: true, windowed: true }
    );
    const chip = container.querySelector('[data-role="rail-chip"][data-phase="running"]');
    expect(chip?.textContent).toContain("Running tests…");
    expect(chip?.querySelector(".cx-shimmer-text")).not.toBeNull();
  });

  it("opens a chip's body under the beat and shuts it again", () => {
    const message = readChatMessage({
      id: "m-a",
      order: 1,
      role: "tool",
      text: "",
      toolCallId: "call-a",
      presentation: {
        kind: "tool",
        phase: "completed",
        title: "Ran",
        summary: "",
        icon: "terminal",
        detail: { facts: [{ label: "Status", value: "all green" }] }
      }
    })!;
    const steps = [thought("th"), step("a", { toolCallId: "call-a", subtitle: "pytest" })];
    const projection = projectBeats(steps, false);
    const view = beatViews(projection, steps)[0]!;
    const context: BeatContext = {
      mode: "light",
      chatFontSize: 14,
      density: "standard",
      scope: "turn:group",
      streamNotice: undefined
    };
    render(
      <StepDetailProvider messages={[message]}>
        <ul>
          <RailBeat context={context} view={view} text="x" windowed={false} enter={false} />
        </ul>
      </StepDetailProvider>
    );
    const chip = screen.getByRole("button", { name: /Ran/ });
    expect(chip.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("all green")).toBeNull();
    fireEvent.click(chip);
    expect(chip.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("all green")).toBeDefined();
  });
});

describe("the stop of one running command", () => {
  const running = (shellTaskId?: string) =>
    step("a", {
      phase: "running",
      command: "npm test -- --watch",
      ...(shellTaskId ? { shellTaskId } : {})
    });
  const context: BeatContext = {
    mode: "light",
    chatFontSize: 14,
    density: "standard",
    scope: "turn:group",
    streamNotice: undefined
  };
  const show = (steps: ChatStepView[], stopCommand: (id: string) => Promise<boolean>) =>
    render(
      <StepDetailProvider messages={[]} actions={{ stopCommand }}>
        <ul>
          <RailBeat
            context={context}
            view={beatViews(projectBeats(steps, true), steps)[0]!}
            text=""
            windowed={false}
            enter={false}
          />
        </ul>
      </StepDetailProvider>
    );

  it("stands on a command the runtime lets go of alone, and nowhere else", async () => {
    const stop = vi.fn().mockResolvedValue(false);
    show([running()], stop);
    expect(screen.queryByRole("button", { name: "Stop this command" })).toBeNull();
    cleanup();
    show([running("shell_1")], stop);
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "Stop this command" });
    fireEvent.click(button);
    expect(stop).toHaveBeenCalledWith("shell_1");
    expect(button.disabled).toBe(true);
    await waitFor(() => expect(button.disabled).toBe(false));
  });

  it("says on the row who stopped it", () => {
    show([step("a", { phase: "cancelled", outcome: "stopped by you" })], vi.fn());
    expect(screen.getByText("stopped by you")).toBeDefined();
  });
});

describe("a beat's thought", () => {
  const shown = (container: HTMLElement): string | null | undefined =>
    container.querySelector('[data-role="beat-thought"]')?.getAttribute("data-mode");

  it("rests as a tail, windows while it is the newest of a live turn, opens in full on a click", () => {
    const resting = renderBeat([thought("th"), step("a")]);
    expect(shown(resting)).toBe("tail");
    cleanup();
    const live = renderBeat([thought("th"), step("a")], { windowed: true, live: true });
    expect(shown(live)).toBe("window");
    fireEvent.click(live.querySelector('[data-role="beat-thought"] [role="button"]')!);
    expect(shown(live)).toBe("full");
    expect(turnGroupExpansion.thoughtOpen("turn:group:th")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Show less" }));
    expect(shown(live)).toBe("window");
  });

  it("hides it at the compact density behind a small control that opens it", () => {
    const container = renderBeat([thought("th"), step("a")], { density: "compact" });
    expect(shown(container)).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "Thought" }));
    expect(shown(container)).toBe("full");
  });

  it("shows a finished thought in full at the detailed density, and the click wins over it", () => {
    const container = renderBeat([thought("th"), step("a")], { density: "detailed" });
    expect(shown(container)).toBe("full");
    fireEvent.click(screen.getByRole("button", { name: "Show less" }));
    expect(shown(container)).toBe("tail");
  });

  it("draws no thought text for a thought that has none yet", () => {
    const container = renderBeat([thought("th"), step("a")], { text: "" });
    expect(container.querySelector('[data-role="beat-thought"]')).toBeNull();
    expect(container.querySelector('[data-role="rail-chip"]')).not.toBeNull();
  });
});
