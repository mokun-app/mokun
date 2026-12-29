// @vitest-environment jsdom
import { withGroups } from "../../test/fixtures/turn-groups.js";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ChatTimeline } from "./ChatTimeline.js";

const base = { order: 1, createdAt: 0 };

function toolRow(id: string, order: number, title: string): Record<string, unknown> {
  return {
    ...base,
    id,
    order,
    role: "tool",
    text: `${title} output`,
    toolName: "workspace_read",
    presentation: { kind: "tool", phase: "completed", title, summary: title, icon: "read" }
  };
}

function setMetrics(
  el: Element,
  metrics: { scrollTop: number; scrollHeight: number; clientHeight: number }
): void {
  for (const [key, value] of Object.entries(metrics)) {
    Object.defineProperty(el, key, { value, configurable: true, writable: true });
  }
}

describe("ChatTimeline", () => {
  it("renders rows, the live rail, and streaming text without announcing the stream", () => {
    render(
      <ChatTimeline
        mode="light"
        messages={[{ ...base, id: "u1", role: "user", text: "Hi" }]}
        liveTurn={withGroups({
          turnId: "live",
          startedAt: 1,
          steps: [
            {
              id: "s1",
              kind: "thinking",
              phase: "running",
              title: "Thinking",
              summary: "…",
              icon: "tool"
            }
          ]
        })}
        streamingText="partial…"
        streamingReasoning="The model is checking each possibility carefully."
        streamRevealMode="instant"
      />
    );
    expect(screen.getByText("Hi")).toBeDefined();
    // A live group is shut: its thought shows once the user opens it.
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    const stream = document.querySelector('[data-role="streaming-answer"]');
    expect(stream?.getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByText("partial…")).toBeDefined();
    expect(screen.getByText("The model is checking each possibility carefully.")).toBeDefined();
  });

  it("labels a bounded live reasoning excerpt and keeps the newest tail", () => {
    const reasoning = `${"x".repeat(6_001)}recent-tail-sentinel`;
    render(
      <ChatTimeline
        mode="light"
        messages={[]}
        liveTurn={withGroups({
          turnId: "live",
          startedAt: 1,
          steps: [
            {
              id: "thought",
              kind: "thinking",
              phase: "running",
              title: "Thinking",
              summary: "…",
              icon: "memory"
            }
          ]
        })}
        streamingText={null}
        streamingReasoning={reasoning}
      />
    );

    fireEvent.click(screen.getByRole("button", { expanded: false }));
    const body = document.querySelector('[data-role="thinking-body"]');
    expect(body?.textContent?.length).toBeLessThanOrEqual(6_000);
    expect(body?.textContent?.endsWith("recent-tail-sentinel")).toBe(true);
    expect(screen.getByRole("note").textContent).toMatch(/latest live excerpt/i);
    expect(screen.getByRole("note").textContent).toMatch(/available after completion/i);
  });

  it("suppresses span-owned tool rows and keeps unowned ones", () => {
    render(
      <ChatTimeline
        mode="light"
        messages={[
          { ...base, id: "u1", role: "user", text: "Do it" },
          toolRow("t-owned", 2, "Owned read"),
          {
            ...base,
            id: "a1",
            order: 3,
            role: "assistant",
            text: "Done",
            turnPresentation: withGroups({
              turnId: "t1",
              startedAt: 1,
              collapseSummary: "Owned read",
              steps: [
                {
                  id: "s1",
                  kind: "tool",
                  phase: "completed",
                  title: "Owned read",
                  summary: "Owned read",
                  icon: "read"
                }
              ]
            })
          },
          { ...base, id: "u2", order: 4, role: "user", text: "More" },
          toolRow("t-free", 5, "Free read")
        ]}
        liveTurn={null}
        streamingText={null}
      />
    );
    // Owned tool row suppressed (the rail paints its one step as a plain row); unowned span tool renders.
    expect(screen.queryByText("Owned read output")).toBeNull();
    expect(screen.getByText("Owned read")).toBeDefined();
    expect(screen.getByText("Free read")).toBeDefined();
  });

  it("shows completed reasoning from turn chrome when the answer owns it", () => {
    render(
      <ChatTimeline
        mode="light"
        messages={[
          { ...base, id: "u1", role: "user", text: "weather?" },
          {
            ...base,
            id: "a-thought",
            order: 2,
            role: "assistant",
            text: "",
            reasoning: "The user is asking about tomorrow's weather…"
          },
          {
            ...base,
            id: "a-answer",
            order: 3,
            role: "assistant",
            text: "Morgen wird es sonnig.",
            turnPresentation: withGroups({
              turnId: "t1",
              startedAt: 1,
              steps: [
                {
                  id: "th1",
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
                  summary: "heidelberg",
                  icon: "web",
                  toolName: "web_search"
                }
              ]
            })
          }
        ]}
        liveTurn={null}
        streamingText={null}
      />
    );
    // The message-level accordion is suppressed; the owning turn rail shows the thought
    // in the beat of the tool it led to, once its header is opened.
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    expect(screen.getAllByText(/asking about tomorrow/i)).toHaveLength(1);
    expect(screen.getAllByText("Searched web").at(-1)?.closest('[data-role="rail-beat"]')).toBe(
      screen.getByText(/asking about tomorrow/i).closest('[data-role="rail-beat"]')
    );
    expect(screen.getByText("Morgen wird es sonnig.")).toBeDefined();
  });

  it("suppresses trailing-span tools while the live rail owns them", () => {
    render(
      <ChatTimeline
        mode="dark"
        messages={[
          { ...base, id: "u1", role: "user", text: "Go" },
          toolRow("t-live", 2, "Live read")
        ]}
        liveTurn={withGroups({
          turnId: "live",
          startedAt: 1,
          steps: [
            {
              id: "s1",
              kind: "tool",
              phase: "running",
              title: "Live read",
              summary: "Live read",
              icon: "read"
            }
          ]
        })}
        streamingText={null}
      />
    );
    expect(screen.queryByText("Live read output")).toBeNull();
    expect(screen.getByText("Live read…")).toBeDefined();
  });

  it("paints finished mid-turn prose between its tool groups, once", () => {
    const railTool = (id: string, title: string): Record<string, unknown> => ({
      id,
      kind: "tool",
      phase: "completed",
      title,
      summary: title,
      icon: "read",
      toolName: "workspace_read"
    });
    render(
      <ChatTimeline
        mode="light"
        messages={[
          { ...base, id: "u1", order: 1, role: "user", text: "Fix it" },
          toolRow("t1", 2, "Read config"),
          { ...base, id: "a-mid", order: 3, role: "assistant", text: "Now checking the tests." },
          toolRow("t2", 4, "Read tests"),
          {
            ...base,
            id: "a-final",
            order: 5,
            role: "assistant",
            text: "All green.",
            turnPresentation: withGroups({
              turnId: "t",
              startedAt: 1,
              steps: [
                railTool("s1", "Read config"),
                {
                  id: "ans",
                  kind: "answer",
                  phase: "completed",
                  title: "Answer",
                  summary: "Now checking the tests.",
                  messageId: "a-mid",
                  icon: "tool"
                },
                railTool("s2", "Read tests")
              ]
            })
          }
        ]}
        liveTurn={null}
        streamingText={null}
      />
    );
    expect(screen.getAllByText("Now checking the tests.")).toHaveLength(1);
    expect(document.getElementById("message-a-mid")).toBeNull();
    const groups = document.querySelectorAll('[data-role="turn-group"]');
    const prose = document.querySelector('[data-role="turn-answer"]');
    const final = screen.getByText("All green.");
    expect(groups).toHaveLength(2);
    const follows = (a: Node, b: Node): boolean =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(groups[0]!, prose!)).toBe(true);
    expect(follows(prose!, groups[1]!)).toBe(true);
    expect(follows(groups[1]!, final)).toBe(true);
  });

  it("paints live mid-turn prose in rail order, then the stream", () => {
    render(
      <ChatTimeline
        mode="light"
        messages={[
          { ...base, id: "u1", order: 1, role: "user", text: "Fix it" },
          toolRow("t1", 2, "Read config"),
          { ...base, id: "a-mid", order: 3, role: "assistant", text: "Now checking the tests." },
          toolRow("t2", 4, "Read tests")
        ]}
        liveTurn={withGroups({
          turnId: "live",
          startedAt: 1,
          steps: [
            {
              id: "s1",
              kind: "tool",
              phase: "completed",
              title: "Read config",
              summary: "Read config",
              icon: "read"
            },
            {
              id: "ans",
              kind: "answer",
              phase: "completed",
              title: "Answer",
              summary: "Now checking the tests.",
              messageId: "a-mid",
              icon: "tool"
            },
            {
              id: "s2",
              kind: "tool",
              phase: "completed",
              title: "Read tests",
              summary: "Read tests",
              icon: "read"
            },
            {
              id: "s3",
              kind: "tool",
              phase: "running",
              title: "Running tests",
              summary: "Running tests",
              icon: "terminal"
            }
          ]
        })}
        streamingText="Almost done"
        streamRevealMode="instant"
      />
    );
    // The live trailing group (the finished and the running tool) is shut; open it.
    fireEvent.click(screen.getAllByRole("button", { expanded: false }).at(-1) as HTMLElement);
    expect(screen.getAllByText("Now checking the tests.")).toHaveLength(1);
    expect(document.getElementById("message-a-mid")).toBeNull();
    const follows = (a: Node, b: Node): boolean =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const earlierGroup = document.querySelector('[data-role="turn-group"]');
    const prose = document.querySelector('[data-role="turn-answer"]');
    const trailing = screen.getByText("Read tests");
    const stream = document.querySelector('[data-role="streaming-answer"]');
    expect(follows(earlierGroup!, prose!)).toBe(true);
    expect(follows(prose!, trailing)).toBe(true);
    expect(follows(trailing, stream!)).toBe(true);
    // The tool in flight is a running chip in the rail, above the stream.
    expect(screen.getByRole("status", { name: "Working" }).textContent).toContain("Running tests…");
    expect(screen.queryByRole("status", { name: "Current activity" })).toBeNull();
  });

  it("renders system rows unfiltered and offers jump-to-latest off-pin", () => {
    render(
      <ChatTimeline
        mode="light"
        messages={[{ ...base, id: "s1", role: "system", text: "Session restored" }]}
        liveTurn={null}
        streamingText={null}
      />
    );
    expect(screen.getByText("Session restored")).toBeDefined();
    const transcript = screen.getByLabelText("Transcript");
    expect(screen.queryByText("Jump to latest")).toBeNull();
    setMetrics(transcript, { scrollTop: 0, scrollHeight: 2000, clientHeight: 400 });
    fireEvent.scroll(transcript);
    expect(screen.getByText("Jump to latest")).toBeDefined();
    setMetrics(transcript, { scrollTop: 1600, scrollHeight: 2000, clientHeight: 400 });
    fireEvent.click(screen.getByText("Jump to latest"));
    expect(screen.queryByText("Jump to latest")).toBeNull();
  });

  it("goes to the end when the person sends while scrolled up, not for other new rows", () => {
    const row = (id: string, role: string, text: string) => ({ ...base, id, role, text });
    const first = [row("u1", "user", "Earlier question")];
    const view = (messages: unknown[], sentCount: number) => (
      <ChatTimeline
        mode="light"
        messages={messages}
        liveTurn={null}
        streamingText={null}
        sentCount={sentCount}
      />
    );
    const { rerender } = render(view(first, 0));
    const transcript = screen.getByLabelText("Transcript");
    setMetrics(transcript, { scrollTop: 0, scrollHeight: 2000, clientHeight: 400 });
    fireEvent.scroll(transcript);
    rerender(view([...first, row("a1", "assistant", "An answer")], 0));
    expect(transcript.scrollTop).toBe(0);
    rerender(view([...first, row("u2", "user", "My follow-up")], 1));
    expect(transcript.scrollTop).toBe(1600);
    expect(screen.queryByText("Jump to latest")).toBeNull();
  });

  it("renders the sources the answer carries as Sources + inline chips", () => {
    const tool = { ...toolRow("t1", 2, "Searched the web"), toolName: "web_search" };
    render(
      <ChatTimeline
        mode="light"
        messages={[
          { ...base, id: "u1", order: 1, role: "user", text: "q" },
          tool,
          {
            ...base,
            id: "a1",
            order: 3,
            role: "assistant",
            text: "Quantum widgets are practical now [1](<https://www.nature.com/a>).",
            citations: [{ url: "https://www.nature.com/a", title: "Quantum widgets" }],
            turnPresentation: withGroups({
              turnId: "t",
              startedAt: 1,
              steps: [
                {
                  id: "s",
                  kind: "tool",
                  phase: "completed",
                  title: "Searched",
                  summary: "Searched",
                  icon: "web"
                }
              ]
            })
          }
        ]}
        liveTurn={null}
        streamingText={null}
      />
    );
    const chip = document.querySelector('[data-role="citation-chip"]');
    expect(chip?.getAttribute("href")).toBe("https://www.nature.com/a");
    expect(chip?.textContent).toBe("1");
    expect(screen.getByRole("list", { name: "Sources" }).textContent).toContain("nature.com");
    expect(screen.queryByText("[1]")).toBeNull();
  });

  it("renders document chips above the user bubble", () => {
    render(
      <ChatTimeline
        mode="light"
        messages={[
          {
            ...base,
            id: "u1",
            role: "user",
            text: "analysiere",
            documentAttachments: [{ id: "d1", filename: "report.csv", chars: 2400 }]
          }
        ]}
        liveTurn={null}
        streamingText={null}
      />
    );
    const chips = screen.getByRole("list", { name: "Attached documents" });
    expect(chips.textContent).toContain("report.csv");
    expect(chips.textContent).toContain("2k chars read");
  });
});
