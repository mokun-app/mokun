// @vitest-environment jsdom
import { withGroups } from "../../test/fixtures/turn-groups.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ChatTimeline } from "./ChatTimeline.js";
import { turnGroupExpansion } from "./turn-group-expansion.js";

// Remembered group choices outlive a mount, so each test starts from none.
afterEach(() => turnGroupExpansion.clear());

const base = { order: 1, createdAt: 0 };

/** Every group folds under its header: the call's own row shows once the header is opened. */
const openRail = (): void => {
  fireEvent.click(screen.getByRole("button", { expanded: false }));
};
/** The header may carry the call's own title; its row is the last button of that name. */
const callRow = (name: RegExp): HTMLElement =>
  screen.getAllByRole("button", { name }).at(-1) as HTMLElement;

const railStep = {
  id: "s1",
  kind: "tool",
  phase: "completed",
  title: "Ran build",
  summary: "npm run build",
  icon: "terminal",
  toolName: "shell_exec",
  toolCallId: "call-1"
};

function toolWithDetail(detail: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return {
    ...base,
    id: "t1",
    order: 2,
    role: "tool",
    text: "",
    toolName: "shell_exec",
    toolCallId: "call-1",
    presentation: {
      kind: "tool",
      phase: "completed",
      title: "Ran build",
      summary: "npm run build",
      icon: "terminal",
      detail,
      ...extra
    }
  };
}

function finishedTurn(tool: Record<string, unknown>) {
  return [
    { ...base, id: "u1", role: "user", text: "Build it" },
    tool,
    {
      ...base,
      id: "a1",
      order: 3,
      role: "assistant",
      text: "Done",
      turnPresentation: withGroups({ turnId: "t1", startedAt: 1, steps: [railStep] })
    }
  ];
}

describe("ChatTimeline step bodies", () => {
  it("shows how long a finished step took", () => {
    const timed = { ...railStep, startedAt: 1_700_000_000_000, completedAt: 1_700_000_042_400 };
    const messages = finishedTurn(
      toolWithDetail({ output: { preview: "built", truncated: false } })
    ).map((row) =>
      row.turnPresentation
        ? { ...row, turnPresentation: { ...row.turnPresentation, steps: [timed] } }
        : row
    );
    render(<ChatTimeline mode="light" messages={messages} liveTurn={null} streamingText={null} />);
    openRail();
    expect(callRow(/Ran build/).getAttribute("title")).toContain("42s");
  });

  it("opens what a running command printed so far", () => {
    const running = {
      ...railStep,
      phase: "running",
      title: "Running build",
      command: "$ npm run build",
      liveOutput: "transforming 214 modules\nrendering chunks",
      startedAt: Date.now() - 65_000
    };
    const liveTurn = withGroups({ turnId: "t1", startedAt: 1, steps: [running] });
    render(
      <ChatTimeline
        mode="light"
        messages={[{ ...base, id: "u1", role: "user", text: "Build it" }]}
        liveTurn={liveTurn}
        streamingText={null}
      />
    );
    openRail();
    const row = callRow(/Running build/);
    expect(row.textContent).toContain("1m 05s");
    fireEvent.click(row);
    const output = document.querySelector('[data-role="step-output"]');
    expect(output?.textContent).toContain("$ npm run build");
    expect(output?.textContent).toContain("rendering chunks");
  });

  it("names the failure's own first line on a failed row with an empty summary", () => {
    const failedStep = { ...railStep, phase: "failed", summary: "" };
    const messages = finishedTurn(
      toolWithDetail({ failure: "The button was covered by a dialog.\nWaited 10 s." })
    ).map((row) =>
      row.turnPresentation
        ? { ...row, turnPresentation: { ...row.turnPresentation, steps: [failedStep] } }
        : row
    );
    render(<ChatTimeline mode="light" messages={messages} liveTurn={null} streamingText={null} />);
    openRail();
    const row = callRow(/Ran build/);
    expect(row.textContent).toContain("The button was covered by a dialog.");
    expect(row.textContent).not.toContain("Waited 10 s.");
  });

  it("feeds the rail from the suppressed tool message and fetches the whole output", async () => {
    const fetchMessageDetails = vi.fn(async () => ({ output: "full output text" }));
    render(
      <ChatTimeline
        mode="light"
        messages={finishedTurn(
          toolWithDetail({
            facts: [{ label: "Duration", value: "4 s" }],
            output: { preview: "short", truncated: true, command: "npm run build" }
          })
        )}
        liveTurn={null}
        streamingText={null}
        actions={{ fetchMessageDetails } as never}
      />
    );
    openRail();
    fireEvent.click(callRow(/Ran build/));
    expect(screen.getByText("4 s")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    await waitFor(() =>
      expect(document.querySelector("[data-role='step-output']")?.textContent).toContain(
        "full output text"
      )
    );
    expect(fetchMessageDetails).toHaveBeenCalledWith("t1");
  });

  it("paints the live order: rail, then the stream; a running tool is a chip in the rail", () => {
    const running = (id: string, title: string) => ({
      id,
      kind: "tool",
      phase: "running",
      title,
      summary: "",
      icon: "terminal",
      toolName: "shell_exec"
    });
    render(
      <ChatTimeline
        mode="light"
        messages={[{ ...base, id: "u1", role: "user", text: "Go" }]}
        liveTurn={withGroups({
          turnId: "live",
          startedAt: 1,
          steps: [{ ...railStep, id: "done" }, running("r1", "Lint"), running("r2", "Test")]
        })}
        streamingText="Working on it"
        streamRevealMode="instant"
      />
    );
    // A live group shows one shimmering line until it is opened.
    expect(screen.getByRole("status", { name: "Working" }).textContent).toContain("Test…");
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    const rail = screen.getByRole("status", { name: "Working" });
    const stream = document.querySelector('[data-role="streaming-answer"]') as Node;
    expect(rail.querySelectorAll('[data-role="rail-chip"][data-phase="running"]')).toHaveLength(2);
    expect(rail.textContent).toContain("Lint…");
    expect(rail.textContent).toContain("Test…");
    expect(screen.queryByRole("status", { name: "Current activity" })).toBeNull();
    expect(rail.compareDocumentPosition(stream) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("diff body", () => {
  const writeStep = { ...railStep, title: "Edited a.ts", icon: "edit", additions: 1, deletions: 1 };
  const diff = "@@ -1 +1 @@\n-old line\n+new line";
  const writeTool = {
    ...toolWithDetail({}, { diff: undefined, title: "Edited a.ts", icon: "edit" }),
    text: "raw tool output that must not repeat"
  };
  const turn = [
    { ...base, id: "u1", role: "user", text: "Edit it" },
    writeTool,
    {
      ...base,
      id: "a1",
      order: 3,
      role: "assistant",
      text: "Done",
      turnPresentation: withGroups({ turnId: "t1", startedAt: 1, steps: [writeStep] })
    }
  ];

  it("fetches the diff the light wire stripped, shows it, and retries a failed fetch", async () => {
    const fetchMessageDetails = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ diff });
    render(
      <ChatTimeline
        mode="light"
        messages={turn}
        liveTurn={null}
        streamingText={null}
        actions={{ fetchMessageDetails } as never}
      />
    );
    openRail();
    fireEvent.click(callRow(/Edited a\.ts/));
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
    const view = await screen.findByLabelText("Diff");
    expect(view.textContent).toContain("old line");
    expect(view.textContent).toContain("new line");
    expect(fetchMessageDetails).toHaveBeenCalledWith("t1");
    expect(screen.queryByText(/raw tool output/)).toBeNull();
    expect(screen.queryByText("Raw output")).toBeNull();
  });

  it("gives a write step without a tool message no body", () => {
    render(
      <ChatTimeline
        mode="light"
        messages={turn.filter((m) => m.id !== "t1")}
        liveTurn={null}
        streamingText={null}
      />
    );
    openRail();
    expect(screen.getAllByText("Edited a.ts").at(-1)?.closest("button")).toBeNull();
  });
});
