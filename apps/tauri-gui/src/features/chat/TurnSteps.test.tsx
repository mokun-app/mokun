// @vitest-environment jsdom
import { withGroups } from "../../test/fixtures/turn-groups.js";
import type { JSX } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { paletteFor } from "../../ui/theme/tokens.js";
import { TurnSteps } from "./TurnSteps.js";
import { turnGroupExpansion } from "./turn-group-expansion.js";

// Remembered group choices outlive a mount, so each test starts from none.
afterEach(() => turnGroupExpansion.clear());

function step(id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    kind: "tool",
    phase: "completed",
    title: `Step ${id}`,
    summary: `Step ${id}`,
    icon: "terminal",
    toolName: "shell_exec",
    ...overrides
  };
}

const chip = (key: string, text: string, failed = false) => ({
  phrase: { key },
  text,
  ...(failed ? { failed: true } : {})
});

const filesHeader = { chips: [chip("explore.read", "2 files")] };
const thoughtHeader = { chips: [chip("collapse.thought_briefly", "Thought briefly")] };

const finishedTurn = withGroups(
  {
    turnId: "t1",
    startedAt: 1,
    collapseSummary: "Edited 1 file",
    steps: [step("s1"), step("s2", { phase: "failed", title: "Flaky test" })],
    filesChanged: {
      files: [{ path: "a.ts", displayName: "a.ts", additions: 3, deletions: 1 }],
      totalAdditions: 3,
      totalDeletions: 1
    }
  },
  {
    chips: [chip("explore.commands", "1 command"), chip("collapse.failed_count", "1 failed", true)]
  }
);

describe("TurnSteps", () => {
  it("announces the live rail; a running tool is a running chip in its beat", () => {
    const turn = withGroups(
      {
        turnId: "live",
        startedAt: 1,
        steps: [step("s1", { phase: "running", title: "Reading" }), step("s2")]
      },
      { chips: [chip("explore.commands", "1 command")] }
    );
    render(<TurnSteps mode="light" live={true} turn={turn} />);
    // A live group shows one line, naming the call in flight, until it is opened.
    expect(screen.getByRole("status", { name: "Working" }).textContent).toContain("Reading…");
    expect(document.querySelector('[data-role="rail-chip"]')).toBeNull();
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    const rail = screen.getByRole("status", { name: "Working" });
    const running = rail.querySelector('[data-role="rail-chip"][data-phase="running"]');
    expect(running?.textContent).toContain("Reading…");
    expect(screen.queryByRole("status", { name: "Current activity" })).toBeNull();
    expect(screen.queryByText("Running")).toBeNull();
    expect(screen.queryByText("Done")).toBeNull();
  });

  it("keeps a finished thought in the beat of the tool it led to, in a window while the turn is live", () => {
    const turn = withGroups({
      turnId: "live",
      startedAt: 1,
      steps: [
        step("a", { title: "Read file" }),
        step("th", {
          kind: "thinking",
          title: "Thought",
          icon: "memory",
          reasoning: "The harbour tests need a fixture first."
        }),
        step("b", { phase: "running", title: "Running tests" })
      ]
    });
    render(<TurnSteps mode="light" live={true} turn={turn} />);
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    const rail = screen.getByRole("status", { name: "Working" });
    const beats = rail.querySelectorAll('[data-role="rail-beat"]');
    expect(beats).toHaveLength(2);
    expect(beats[1]?.querySelector('[data-role="beat-thought"]')?.getAttribute("data-mode")).toBe(
      "window"
    );
    expect(beats[1]?.textContent).toContain("The harbour tests need a fixture first.");
    expect(beats[1]?.textContent).toContain("Running tests…");
  });

  it("renders mid-turn prose as plain text between tool groups, in rail order", () => {
    render(
      <TurnSteps
        mode="light"
        live={false}
        turn={withGroups({
          turnId: "t",
          startedAt: 0,
          steps: [
            step("s1", { title: "First command" }),
            step("a1", {
              kind: "answer",
              title: "Answer",
              summary: "Now checking the tests.",
              icon: "tool"
            }),
            step("s2", { title: "Second command" })
          ]
        })}
      />
    );
    const groups = document.querySelectorAll('[data-role="turn-group"]');
    const prose = document.querySelector('[data-role="turn-answer"]');
    expect(groups).toHaveLength(2);
    expect(prose?.textContent).toBe("Now checking the tests.");
    // group → prose → group in document order; no icon row for the answer.
    expect(
      groups[0]!.compareDocumentPosition(prose!) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      prose!.compareDocumentPosition(groups[1]!) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(document.querySelector('li[data-kind="answer"]')).toBeNull();
  });

  it("paints a one-tool group as a plain row, also above an answer", () => {
    render(
      <TurnSteps
        mode="light"
        live={true}
        turn={withGroups({
          turnId: "live",
          startedAt: 0,
          steps: [
            step("s1", { title: "Earlier command" }),
            step("a1", {
              kind: "answer",
              title: "Answer",
              summary: "Next I'll build.",
              icon: "tool"
            }),
            step("s2", { title: "Build" })
          ]
        })}
      />
    );
    expect(screen.getByText("Earlier command")).toBeDefined();
    expect(screen.getByText("Next I'll build.")).toBeDefined();
    expect(screen.getByText("Build")).toBeDefined();
  });

  it("shows what a running tool does right now from its live activity line", () => {
    render(
      <TurnSteps
        mode="light"
        live={true}
        turn={withGroups({
          turnId: "live",
          startedAt: 1,
          steps: [
            step("s1", {
              phase: "running",
              title: "Researching",
              toolName: "deep_research",
              icon: "web",
              activity: "Round 2 · reading 6 pages (pitchfork.com, …)"
            })
          ]
        })}
      />
    );
    // The live group's one line names the running call and its live activity.
    expect(
      screen.getByRole("button", {
        name: "Researching… Round 2 · reading 6 pages (pitchfork.com, …)"
      })
    ).toBeDefined();
  });

  it("does not attach the retained stream to a completed thinking episode", () => {
    render(
      <TurnSteps
        mode="light"
        live={true}
        streamingReasoning="reasoning that arrived after the answer started"
        turn={withGroups({
          turnId: "live",
          startedAt: 1,
          steps: [
            step("thought", {
              kind: "thinking",
              phase: "completed",
              title: "Thought",
              summary: "…",
              icon: "memory"
            })
          ]
        })}
      />
    );

    expect(document.querySelector('[data-role="thinking-body"]')).toBeNull();
    expect(screen.queryByText("reasoning that arrived after the answer started")).toBeNull();
  });

  it("attaches the stream to a new running thinking episode", () => {
    render(
      <TurnSteps
        mode="light"
        live={true}
        streamingReasoning="reasoning for the new episode"
        turn={withGroups({
          turnId: "live",
          startedAt: 1,
          steps: [
            step("thought-old", {
              kind: "thinking",
              phase: "completed",
              title: "Thought",
              summary: "…",
              icon: "memory"
            }),
            step("thought-new", {
              kind: "thinking",
              phase: "running",
              title: "Thinking",
              summary: "…",
              icon: "memory"
            })
          ]
        })}
      />
    );

    fireEvent.click(screen.getByRole("button", { expanded: false }));
    const bodies = document.querySelectorAll('[data-role="thinking-body"]');
    expect(bodies).toHaveLength(1);
    expect(bodies[0]?.textContent).toBe("reasoning for the new episode");
    expect(bodies[0]?.closest("li")?.getAttribute("data-live")).toBe("true");
  });

  it("keeps the thought's beat and its text when the thought settles", () => {
    const thought = (phase: string): Record<string, unknown> =>
      step("thought", {
        kind: "thinking",
        phase,
        title: phase === "running" ? "Thinking" : "Thought",
        summary: "…",
        icon: "memory",
        reasoning: "first line of the thought",
        ...(phase === "running" ? {} : { completedAt: 3 })
      });
    const view = (phase: string, streaming: string | null, live = true): JSX.Element => (
      <TurnSteps
        mode="light"
        live={live}
        streamingReasoning={streaming}
        turn={withGroups({ turnId: "live", startedAt: 1, steps: [thought(phase)] })}
      />
    );
    const { rerender } = render(view("running", "first line of the thought"));
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    const beat = document.querySelector('[data-role="rail-beat"]');
    expect(beat?.getAttribute("data-live")).toBe("true");
    expect(beat?.textContent).toContain("first line of the thought");

    rerender(view("completed", null));
    const settled = document.querySelector('[data-role="rail-beat"]');
    expect(settled).toBe(beat);
    expect(settled?.getAttribute("data-live")).toBe("false");
    expect(settled?.classList.contains("cx-row-in")).toBe(false);
    // Shown text stays: the newest thought of a live turn keeps its window.
    expect(settled?.textContent).toContain("first line of the thought");

    // Once the turn ends it rests as a two-line tail: the same text, a shorter frame.
    rerender(view("completed", null, false));
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    const tail = document.querySelector('[data-role="beat-thought"]');
    expect(tail?.getAttribute("data-mode")).toBe("tail");
    expect(tail?.textContent).toContain("first line of the thought");
  });

  it("uses the synthetic live thought only before any thinking episode exists", () => {
    render(
      <TurnSteps
        mode="light"
        live={true}
        streamingReasoning="reasoning arrived before the first rail patch"
        turn={withGroups({ turnId: "live", startedAt: 1, steps: [step("tool")] })}
      />
    );

    // The synthetic thought is a live group of its own: one line says "Thinking", its text opens under it.
    const thinking = screen.getAllByRole("button", { expanded: false }).at(-1) as HTMLElement;
    expect(thinking.textContent).toContain("Thinking…");
    fireEvent.click(thinking);
    expect(screen.getByText("reasoning arrived before the first rail patch")).toBeDefined();
  });

  it("does not synthesize thinking while a live tool step owns activity", () => {
    render(
      <TurnSteps
        mode="light"
        live={true}
        streamingReasoning="retained reasoning after the tool boundary"
        turn={withGroups({
          turnId: "live",
          startedAt: 1,
          steps: [step("tool-running", { phase: "running", title: "Searching" })]
        })}
      />
    );

    expect(document.querySelector('[data-role="thinking-body"]')).toBeNull();
    expect(document.querySelector('[data-kind="thinking"]')).toBeNull();
  });

  it("collapses finished turns behind the explore summary and expands on demand", async () => {
    render(<TurnSteps mode="dark" live={false} turn={finishedTurn} />);
    // ExploreCollapse style — not the middot wire collapseSummary.
    expect(screen.getByRole("button", { name: "1 command, 1 failed" })).toBeDefined();
    // The failed count is drawn in the danger tone.
    const failedChip = screen.getByText("1 failed", { exact: false });
    expect(failedChip.getAttribute("data-role")).toBe("turn-chip-failed");
    // A settled group with a failure nobody retried opens by itself.
    expect(screen.getByText("Flaky test")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "1 command, 1 failed" }));
    // The body leaves by height: inert while it closes, out of the DOM once it has.
    expect(screen.getByText("Flaky test").closest("[inert]")).not.toBeNull();
    await waitFor(() => expect(screen.queryByText("Flaky test")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "1 command, 1 failed" }));
    expect(screen.getByText("Flaky test")).toBeDefined();
    // The red row says it; no separate word chip.
    expect(screen.queryByText("Failed")).toBeNull();
    const probe = document.createElement("span");
    probe.style.color = paletteFor("dark").danger;
    expect(screen.getByText("Flaky test").style.color).toBe(probe.style.color);
    // The files-changed card is the assistant row's (Code tab only), never the rail's.
    expect(screen.queryByText("1 file changed")).toBeNull();
  });

  it("uses explore chips for search + thinking turns", () => {
    render(
      <TurnSteps
        mode="light"
        live={false}
        turn={withGroups(
          {
            turnId: "weather",
            startedAt: 0,
            collapseSummary: "Thought for 2s · Searched web (2)",
            steps: [
              {
                id: "t1",
                kind: "thinking",
                phase: "completed",
                title: "Thought",
                summary: "…",
                icon: "memory",
                thinkingDurationMs: 200
              },
              {
                id: "s1",
                kind: "tool",
                phase: "completed",
                title: "Searched web",
                summary: "weather",
                icon: "web",
                toolName: "web_search"
              },
              {
                id: "s2",
                kind: "tool",
                phase: "completed",
                title: "Searched web",
                summary: "forecast",
                icon: "web",
                toolName: "web_search"
              }
            ]
          },
          {
            chips: [
              chip("collapse.thought_briefly", "Thought briefly"),
              chip("explore.searches", "2 searches")
            ]
          }
        )}
      />
    );
    expect(screen.getByRole("button", { name: "2 searches, Thought briefly" })).toBeDefined();
    expect(screen.queryByText("Thought for 2s · Searched web (2)")).toBeNull();
  });

  it("hydrates a deferred thinking body only when the finished turn is expanded", async () => {
    const fetchTurnDetails = vi.fn().mockResolvedValue(
      withGroups({
        turnId: "deferred",
        startedAt: 0,
        steps: [
          {
            id: "thought",
            kind: "thinking",
            phase: "completed",
            title: "Thought",
            summary: "…",
            icon: "memory",
            reasoning: "The complete reasoning tail marker 50k."
          }
        ]
      })
    );
    render(
      <TurnSteps
        mode="light"
        live={false}
        fetchTurnDetails={fetchTurnDetails}
        messageReasoning="short preview"
        turn={withGroups(
          {
            turnId: "deferred",
            startedAt: 0,
            bodiesDeferred: true,
            steps: [
              {
                id: "thought",
                kind: "thinking",
                phase: "completed",
                title: "Thought",
                summary: "…",
                icon: "memory",
                reasoning: "short preview"
              }
            ]
          },
          thoughtHeader
        )}
      />
    );

    expect(fetchTurnDetails).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Thought briefly" }));
    await waitFor(() => expect(fetchTurnDetails).toHaveBeenCalledWith("deferred"));
    expect(await screen.findByText("The complete reasoning tail marker 50k.")).toBeDefined();
    expect(screen.queryByText("short preview")).toBeNull();
  });

  it("gives each thought of a message its own text, not the message's whole reasoning", () => {
    const thought = (id: string, reasoning: string): Record<string, unknown> =>
      step(id, {
        kind: "thinking",
        phase: "completed",
        title: "Thought",
        summary: "…",
        icon: "memory",
        reasoning
      });
    render(
      <TurnSteps
        mode="light"
        live={false}
        messageReasoning="Check the layout. Then pick the colours."
        turn={withGroups({
          turnId: "done",
          startedAt: 0,
          steps: [
            thought("first", "Check the layout."),
            step("tool", { title: "Read" }),
            thought("second", "Then pick the colours.")
          ]
        })}
      />
    );
    const text = document.body.textContent ?? "";
    expect(text).not.toContain("Check the layout. Then pick the colours.");
  });

  it("keeps a group the user shut closed while the live rail grows", async () => {
    const tools = (count: number): Record<string, unknown>[] =>
      Array.from({ length: count }, (_, index) => step(`s${index}`, { title: `Tool ${index}` }));
    const turn = (steps: Record<string, unknown>[]) =>
      withGroups({ turnId: "live", startedAt: 0, steps }, filesHeader);
    const { rerender } = render(<TurnSteps mode="light" live={true} turn={turn(tools(2))} />);
    // A live group stays shut until the user opens it.
    expect(screen.queryByText("Tool 1")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /2 files/ }));
    expect(screen.getByText("Tool 1")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: /2 files/ }));
    await waitFor(() => expect(screen.queryByText("Tool 1")).toBeNull());

    rerender(<TurnSteps mode="light" live={true} turn={turn(tools(3))} />);
    expect(screen.queryByText("Tool 2")).toBeNull();

    const answer = step("a1", { kind: "answer", summary: "Next step.", icon: "tool" });
    rerender(
      <TurnSteps
        mode="light"
        live={true}
        turn={turn([...tools(3), answer, step("s9", { title: "Later" })])}
      />
    );
    expect(screen.queryByText("Tool 0")).toBeNull();
    // The group after the prose is shut like any other.
    expect(screen.queryByText("Later")).toBeNull();
  });

  it("folds a live group to the density default once text follows or the turn ends", () => {
    const tools = (count: number): Record<string, unknown>[] =>
      Array.from({ length: count }, (_, index) => step(`s${index}`, { title: `Tool ${index}` }));
    const turn = (steps: Record<string, unknown>[]) =>
      withGroups({ turnId: "live", startedAt: 0, steps }, filesHeader);
    const answer = step("a1", { kind: "answer", summary: "Done reading.", icon: "tool" });
    const header = (): HTMLElement => screen.getByRole("button", { name: /2 files/ });
    const { rerender } = render(<TurnSteps mode="light" live={true} turn={turn(tools(2))} />);
    fireEvent.click(header());
    expect(header().getAttribute("aria-expanded")).toBe("true");
    rerender(<TurnSteps mode="light" live={true} turn={turn([...tools(2), answer])} />);
    expect(header().getAttribute("aria-expanded")).toBe("false");
    // A choice made after the group settled persists.
    fireEvent.click(header());
    rerender(<TurnSteps mode="light" live={false} turn={turn([...tools(2), answer])} />);
    expect(header().getAttribute("aria-expanded")).toBe("true");
  });

  it("folds a live group when the turn ends", () => {
    const steps = [step("s0", { title: "Tool 0" }), step("s1", { title: "Tool 1" })];
    const turn = withGroups(
      { turnId: "live", startedAt: 0, steps },
      { chips: [chip("explore.commands", "2 commands")] }
    );
    const { rerender } = render(<TurnSteps mode="light" live={true} turn={turn} />);
    fireEvent.click(screen.getByRole("button", { name: /2 commands/ }));
    expect(screen.getByRole("button", { name: /2 commands/ }).getAttribute("aria-expanded")).toBe(
      "true"
    );
    rerender(<TurnSteps mode="light" live={false} turn={turn} />);
    expect(screen.getByRole("button", { name: /2 commands/ }).getAttribute("aria-expanded")).toBe(
      "false"
    );
  });

  it("fetches a deferred body again once the rail has moved on", async () => {
    const thought = (phase: string, reasoning: string): Record<string, unknown> => ({
      id: "thought",
      kind: "thinking",
      phase,
      title: "Thought",
      summary: "…",
      icon: "memory",
      reasoning
    });
    const fetchTurnDetails = vi
      .fn()
      .mockResolvedValueOnce(
        withGroups({
          turnId: "grow",
          startedAt: 0,
          steps: [thought("running", "Partial reasoning so far.")]
        })
      )
      .mockResolvedValue(
        withGroups({
          turnId: "grow",
          startedAt: 0,
          steps: [thought("completed", "Partial reasoning so far, and the rest of it.")]
        })
      );
    const turn = (phase: string): Record<string, unknown> =>
      withGroups({
        turnId: "grow",
        startedAt: 0,
        bodiesDeferred: true,
        steps: [step("t1"), step("t2"), thought(phase, "Partial")]
      });
    const { rerender } = render(
      <TurnSteps
        mode="light"
        live={false}
        fetchTurnDetails={fetchTurnDetails}
        turn={turn("running")}
      />
    );
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    await waitFor(() => expect(fetchTurnDetails).toHaveBeenCalledTimes(1));
    rerender(
      <TurnSteps
        mode="light"
        live={false}
        fetchTurnDetails={fetchTurnDetails}
        turn={turn("completed")}
      />
    );
    await waitFor(() => expect(fetchTurnDetails).toHaveBeenCalledTimes(2));
  });

  it("falls back to a step count without a summary", () => {
    render(
      <TurnSteps
        mode="light"
        live={false}
        turn={withGroups({
          turnId: "t",
          startedAt: 0,
          steps: [
            step("s1", { icon: "tool", toolName: "unknown_tool" }),
            step("s2", { icon: "tool", toolName: "other_tool" })
          ]
        })}
      />
    );
    expect(screen.getByText("2 steps")).toBeDefined();
  });

  it("renders nothing for invalid or empty turns", () => {
    const { container } = render(<TurnSteps mode="light" live={false} turn={{ nope: true }} />);
    expect(container.textContent).toBe("");
    const { container: empty } = render(
      <TurnSteps
        mode="light"
        live={false}
        turn={withGroups({ turnId: "t", startedAt: 0, steps: [] })}
      />
    );
    expect(empty.textContent).toBe("");
  });

  it("merges same-title calls of one beat into one chip; a later beat starts a new one", () => {
    const search = (id: string, subtitle: string): Record<string, unknown> =>
      step(id, { title: "Searched", summary: subtitle, subtitle });
    const thought = (id: string, reasoning: string): Record<string, unknown> =>
      step(id, { kind: "thinking", title: "Thought", summary: "…", icon: "memory", reasoning });
    render(
      <TurnSteps
        mode="light"
        live={false}
        turn={withGroups(
          {
            turnId: "t",
            startedAt: 0,
            steps: [
              thought("th1", "weigh mulch against compost"),
              search("s1", "compost"),
              search("s2", "mulch"),
              thought("th2", "now the tools"),
              search("s3", "trowel")
            ]
          },
          thoughtHeader
        )}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /Thought briefly/ }));
    const chips = document.querySelectorAll('[data-role="rail-chip"]');
    expect(chips).toHaveLength(2);
    expect(chips[0]?.textContent).toContain("compost, mulch");
    expect(chips[1]?.textContent).toContain("trowel");
    expect(screen.getByText("weigh mulch against compost")).toBeDefined();
  });

  it("folds a long live group to its last beats", () => {
    const steps = Array.from({ length: 6 }, (_, i) => [
      step(`th${i}`, {
        kind: "thinking",
        title: "Thought",
        icon: "memory",
        reasoning: `Thought ${i}`
      }),
      step(`s${i}`, { title: `Tool ${i}` })
    ]).flat();
    render(
      <TurnSteps mode="light" live={true} turn={withGroups({ turnId: "t", startedAt: 0, steps })} />
    );
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    expect(screen.queryByText("Tool 1")).toBeNull();
    expect(screen.getByText("Tool 2")).toBeDefined();
    fireEvent.click(screen.getByText("2 earlier steps"));
    expect(screen.getByText("Tool 0")).toBeDefined();
    expect(screen.queryByText("2 earlier steps")).toBeNull();
  });

  it("shows the running tool's target beside its title", () => {
    const turn = withGroups({
      turnId: "live-target",
      startedAt: 1,
      steps: [
        step("s1", {
          phase: "running",
          title: "Running a command",
          summary: "Running · pytest",
          subtitle: "pytest"
        })
      ]
    });
    render(<TurnSteps mode="light" live={true} turn={turn} />);
    expect(screen.getByRole("button", { name: "Running a command… pytest" })).toBeDefined();
  });
});

describe("TurnSteps one form for every group", () => {
  const lone = (live: boolean, steps: Record<string, unknown>[]) =>
    render(
      <TurnSteps
        mode="light"
        live={live}
        turn={withGroups({ turnId: "one", startedAt: 1, steps })}
      />
    );

  it("folds a finished single call under its own title and target", () => {
    lone(false, [step("s1", { title: "Read file", subtitle: "a.ts" })]);
    const header = screen.getByRole("button", { name: "Read file a.ts" });
    expect(header.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector('[data-role="rail-beat"]')).toBeNull();
    fireEvent.click(header);
    expect(document.querySelector('[data-role="rail-beat"]')).not.toBeNull();
  });

  it("folds a finished thought-only group under its duration", () => {
    lone(false, [
      step("th", { kind: "thinking", title: "Thought", icon: "memory", thinkingDurationMs: 7_000 })
    ]);
    const header = screen.getByRole("button", { name: "Thought for 7s" });
    expect(header.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector('[data-role="beat-thought"]')).toBeNull();
  });

  it("says thinking in one line from the first step, before any call started", () => {
    lone(true, [
      step("th", { kind: "thinking", phase: "running", title: "Thinking", icon: "memory" })
    ]);
    const header = screen.getByRole("button", { expanded: false });
    expect(header.textContent).toContain("Thinking");
    expect(document.querySelector('[data-role="beat-thought"]')).toBeNull();
  });
});
