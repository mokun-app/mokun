// @vitest-environment jsdom
import type { JSX } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TurnStepGroup } from "./TurnStepGroup.js";
import { StepDetailProvider } from "./step-detail-host.js";
import { useRailOpen } from "./RailDisclosure.js";
import { turnGroupExpansion } from "./turn-group-expansion.js";

const projection = { visibleFrom: 0, foldedSteps: 0, liveThoughtId: null } as never;
const header = {
  headline: undefined,
  chips: [{ key: "explore.read", text: "Explored 2 files", failed: false }],
  runningThoughtLabel: null,
  stepCount: 2
};

function group(live: boolean, groupId = "seg-1") {
  return (
    <TurnStepGroup
      groupId={groupId}
      mode="light"
      header={header}
      icon={"folder" as never}
      chatFontSize={14}
      onExpand={() => {}}
      openByDefault={false}
      live={live}
      fallbackTitle="Step"
      projection={projection}
      diff={{ additions: 0, deletions: 0 }}
    >
      {() => <span>rows</span>}
    </TurnStepGroup>
  );
}

afterEach(() => turnGroupExpansion.clear());

describe("a shut live group", () => {
  it("carries the stop of the command it waits on, which does not open the group", () => {
    const stopCommand = vi.fn().mockResolvedValue(true);
    const running = {
      id: "a",
      kind: "tool",
      phase: "running",
      title: "Running the tests",
      summary: "",
      icon: "terminal",
      shellTaskId: "shell_1"
    } as const;
    render(
      <StepDetailProvider messages={[]} actions={{ stopCommand }}>
        <TurnStepGroup
          groupId="seg-live"
          mode="light"
          header={header}
          icon={"folder" as never}
          chatFontSize={14}
          onExpand={() => {}}
          openByDefault={false}
          live
          liveLine={{ text: "Running the tests", steps: [running] }}
          fallbackTitle="Step"
          projection={projection}
          diff={{ additions: 0, deletions: 0 }}
        >
          {() => <span>rows</span>}
        </TurnStepGroup>
      </StepDetailProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: "Stop this command" }));
    expect(stopCommand).toHaveBeenCalledWith("shell_1");
    const line = screen.getByRole("button", { name: "Running the tests" });
    expect(line.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(line);
    expect(screen.queryByRole("button", { name: "Stop this command" })).toBeNull();
  });
});

describe("TurnStepGroup remembered choice", () => {
  it("keeps an opened group open across a remount (chat switch)", () => {
    const first = render(group(false));
    fireEvent.click(screen.getByRole("button", { name: "Explored 2 files" }));
    expect(
      screen.getByRole("button", { name: "Explored 2 files" }).getAttribute("aria-expanded")
    ).toBe("true");
    first.unmount();
    render(group(false));
    expect(
      screen.getByRole("button", { name: "Explored 2 files" }).getAttribute("aria-expanded")
    ).toBe("true");
  });

  it("drops a choice made live once the group settles", () => {
    turnGroupExpansion.rememberChoice("seg-2", true, true);
    expect(turnGroupExpansion.choice("seg-2", false)).toBeNull();
    expect(turnGroupExpansion.choice("seg-2", true)).toBe(true);
    turnGroupExpansion.settle("seg-2");
    expect(turnGroupExpansion.choice("seg-2", true)).toBeNull();
  });

  it("forgets the oldest choice past the cap", () => {
    for (let i = 0; i < 401; i += 1) turnGroupExpansion.rememberChoice(`g${i}`, true, false);
    expect(turnGroupExpansion.choice("g0", false)).toBeNull();
    expect(turnGroupExpansion.choice("g400", false)).toBe(true);
  });
});

describe("TurnStepGroup thought clock", () => {
  const thinking = {
    headline: undefined,
    chips: [{ key: "collapse.thinking", text: "Thinking…", failed: false }],
    runningThoughtLabel: "Thinking for 2m 12s",
    stepCount: 1
  };
  const clockGroup = (openByDefault: boolean, groupId: string) => (
    <TurnStepGroup
      groupId={groupId}
      mode="light"
      header={thinking}
      icon={"folder" as never}
      chatFontSize={14}
      onExpand={() => {}}
      openByDefault={openByDefault}
      live
      fallbackTitle="Step"
      projection={projection}
      diff={{ additions: 0, deletions: 0 }}
    >
      {() => <span data-testid="line">beats</span>}
    </TurnStepGroup>
  );

  it("trails the clock in the header while folded and draws no beats", () => {
    render(clockGroup(false, "clock-folded"));
    expect(screen.getByRole("button", { name: "Thinking for 2m 12s" })).toBeDefined();
    expect(screen.queryByTestId("line")).toBeNull();
  });

  it("keeps the clock in the header while open: the beats carry no clock", () => {
    render(clockGroup(true, "clock-open"));
    expect(screen.getByTestId("line")).toBeDefined();
    expect(screen.getByRole("button", { name: "Thinking for 2m 12s" })).toBeDefined();
  });
});

describe("remembered thoughts", () => {
  it("keeps a thought the reader opened past the group's settling", () => {
    turnGroupExpansion.rememberThought("turn:g:th1", true);
    turnGroupExpansion.settle("turn:g");
    expect(turnGroupExpansion.thoughtOpen("turn:g:th1")).toBe(true);
    expect(turnGroupExpansion.thoughtOpen("turn:g:th2")).toBeNull();
  });
});

describe("TurnStepGroup ⌥-click", () => {
  function Row(): JSX.Element {
    const { open, toggle } = useRailOpen();
    return (
      <button type="button" data-testid="row" data-open={open} onClick={toggle}>
        row
      </button>
    );
  }
  const altGroup = (
    <TurnStepGroup
      groupId="alt-1"
      mode="light"
      header={header}
      icon={"folder" as never}
      chatFontSize={14}
      onExpand={() => {}}
      openByDefault={false}
      live={false}
      fallbackTitle="Step"
      projection={projection}
      diff={{ additions: 0, deletions: 0 }}
    >
      {() => <Row />}
    </TurnStepGroup>
  );
  const head = (): HTMLElement => screen.getByRole("button", { name: "Explored 2 files" });

  it("opens the group with every body, and closes it with them again", () => {
    render(altGroup);
    fireEvent.click(head(), { altKey: true });
    expect(head().getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("row").getAttribute("data-open")).toBe("true");
    fireEvent.click(head(), { altKey: true });
    expect(head().getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(head());
    expect(screen.getByTestId("row").getAttribute("data-open")).toBe("false");
  });

  it("lets a row decide for itself until the group's switch flips again", () => {
    render(altGroup);
    fireEvent.click(head(), { altKey: true });
    fireEvent.click(screen.getByTestId("row"));
    expect(screen.getByTestId("row").getAttribute("data-open")).toBe("false");
  });

  it("offers the same action in the header's context menu", () => {
    render(altGroup);
    fireEvent.contextMenu(head());
    fireEvent.click(screen.getByRole("menuitem", { name: "Expand all" }));
    expect(head().getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("row").getAttribute("data-open")).toBe("true");
  });
});
