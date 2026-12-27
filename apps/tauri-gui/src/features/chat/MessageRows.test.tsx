// @vitest-environment jsdom
import { withGroups } from "../../test/fixtures/turn-groups.js";
import { describe, expect, it, vi } from "vitest";
import { render, fireEvent, screen } from "@testing-library/react";
import { MessageRows } from "./MessageRows.js";
import { ChatSurfaceContext, type ChatSurface } from "./chat-surface.js";
import { ProseFaceContext, proseFaceFor } from "./prose-face.js";

const base = { order: 1, createdAt: 0 };

describe("MessageRows", () => {
  it("renders user, assistant, system, and tool rows", () => {
    render(
      <MessageRows
        mode="light"
        messages={[
          { ...base, id: "u1", role: "user", text: "Hello" },
          { ...base, id: "a1", order: 2, role: "assistant", text: "Hi there" },
          { ...base, id: "s1", order: 3, role: "system", text: "Session restored" },
          {
            ...base,
            id: "t1",
            order: 4,
            role: "tool",
            text: "raw",
            toolName: "workspace_read",
            presentation: {
              kind: "tool",
              phase: "completed",
              title: "Read auth.ts",
              summary: "Read auth.ts",
              icon: "read"
            }
          }
        ]}
      />
    );
    expect(screen.getByText("Hello")).toBeDefined();
    expect(screen.getByText("Hi there")).toBeDefined();
    expect(screen.getByText("Session restored")).toBeDefined();
    expect(screen.getByText("Read auth.ts")).toBeDefined();
  });

  it("hides control-audience rows and skips malformed ones", () => {
    const { container } = render(
      <MessageRows
        mode="light"
        messages={[
          { ...base, id: "c1", role: "assistant", text: "steer", audience: "control" },
          { ...base, id: "bad", role: "hacker", text: "x" },
          { ...base, id: "ok", order: 2, role: "user", text: "Visible" }
        ]}
      />
    );
    expect(container.textContent).not.toContain("steer");
    expect(container.textContent).not.toContain("hacker");
    expect(screen.getByText("Visible")).toBeDefined();
  });

  it("marks failed tool rows with the error tone", () => {
    render(
      <MessageRows
        mode="dark"
        messages={[
          {
            ...base,
            id: "t1",
            role: "tool",
            text: "boom",
            isError: true,
            presentation: {
              kind: "tool",
              phase: "failed",
              title: "Ran tests",
              summary: "1 failed",
              icon: "terminal"
            }
          }
        ]}
      />
    );
    expect(screen.getByText("Ran tests").closest("[data-tone]")?.getAttribute("data-tone")).toBe(
      "error"
    );
  });

  it("renders assistant turn presentations and citation chips", () => {
    render(
      <MessageRows
        mode="light"
        messages={[
          {
            ...base,
            id: "a1",
            role: "assistant",
            text: "Done",
            citations: [{ url: "https://example.com", title: "Source" }],
            turnPresentation: withGroups({
              turnId: "t1",
              startedAt: 1,
              collapseSummary: "Edited 1 file",
              steps: [
                {
                  id: "s1",
                  kind: "tool",
                  phase: "completed",
                  title: "Edit a.ts",
                  summary: "Edit a.ts",
                  icon: "write"
                }
              ]
            })
          }
        ]}
      />
    );
    expect(screen.getByText("Done")).toBeDefined();
    // Swift chip shows the domain; the title lives in the hover card.
    fireEvent.mouseEnter(screen.getAllByRole("link")[0] as Element);
    expect(screen.getByText("Source")).toBeDefined();
    // One edit is a plain row with the file name beside the verb.
    expect(screen.getByText("Edit a.ts")).toBeDefined();
  });

  it("flags deferred bodies instead of presenting partial text as complete", () => {
    render(
      <MessageRows
        mode="light"
        messages={[{ ...base, id: "a1", role: "assistant", text: "partial", textDeferred: true }]}
      />
    );
    expect(screen.getByText("Full text on expand")).toBeDefined();
  });

  it("renders Swift Thought chrome for assistant reasoning", () => {
    render(
      <MessageRows
        mode="light"
        messages={[
          {
            ...base,
            id: "a1",
            role: "assistant",
            text: "Answer",
            reasoning: "I will inspect the auth module carefully"
          }
        ]}
      />
    );
    expect(screen.getByText("Thought")).toBeDefined();
    expect(screen.queryByText("Thinking")).toBeNull();
    expect(screen.getByText(/I will inspect the auth module/)).toBeDefined();
  });

  it("renders expanded assistant reasoning through the markdown renderer", () => {
    const { container } = render(
      <MessageRows
        mode="light"
        messages={[
          {
            ...base,
            id: "a1",
            role: "assistant",
            text: "Answer",
            reasoning: "First **check the cache** now\n\n- read config\n- run tests"
          }
        ]}
      />
    );
    fireEvent.click(screen.getByLabelText("Toggle thinking"));
    const body = container.querySelector('[data-role="thinking"] strong');
    expect(body?.textContent).toBe("check the cache");
    expect(container.querySelectorAll('[data-role="thinking"] li')).toHaveLength(2);
  });

  it("links the runtime's started-agent notice to the run chat", async () => {
    const openAgentRun = vi.fn().mockResolvedValue(null);
    render(
      <MessageRows
        mode="light"
        actions={{
          onCopy: vi.fn(),
          onRegenerate: vi.fn(),
          onEdit: vi.fn(),
          onRewind: vi.fn(),
          onFork: vi.fn(),
          openAgentRun
        }}
        messages={[
          {
            ...base,
            id: "n1",
            role: "system",
            text: "Started agent “Morning overview”",
            noticeKind: "agent_started",
            noticeArgs: { title: "Morning overview", sessionId: "run-1" }
          }
        ]}
      />
    );
    expect(screen.getByText("Started agent “Morning overview”")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(openAgentRun).toHaveBeenCalledWith("run-1", "Morning overview");
  });

  it("shows the notice as plain text where nothing can open the run", () => {
    render(
      <MessageRows
        mode="light"
        messages={[
          {
            ...base,
            id: "n1",
            role: "system",
            text: "Started agent “Morning overview”",
            noticeKind: "agent_started",
            noticeArgs: { title: "Morning overview", sessionId: "run-1" }
          }
        ]}
      />
    );
    expect(screen.getByText("Started agent “Morning overview”")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Open" })).toBeNull();
  });

  describe("body face", () => {
    const renderOn = (surface: ChatSurface): HTMLElement => {
      const { container } = render(
        <ProseFaceContext.Provider value={proseFaceFor(surface)}>
          <MessageRows
            mode="light"
            chatFontSize={14}
            messages={[
              { ...base, id: "u1", role: "user", text: "Bitte prüfe den Build" },
              {
                ...base,
                id: "a1",
                order: 2,
                role: "assistant",
                text: "Der Build ist grün.\n\n## Ergebnis\n\nAlles gut."
              }
            ]}
          />
        </ProseFaceContext.Provider>
      );
      return container;
    };

    it("sets the Code bubble and answer in the sans, headings stay serif", () => {
      const container = renderOn("code");
      const bubble = screen.getByText("Bitte prüfe den Build");
      expect(bubble.style.fontFamily).toContain("Geist Sans");
      expect(bubble.style.fontSize).toBe("12px");
      expect(bubble.className).not.toContain("mokun-prose-body");
      const answer = container.querySelector('[data-role="markdown"]') as HTMLElement;
      expect(answer.style.fontFamily).toContain("Geist Sans");
      expect(answer.style.fontSize).toBe("12px");
      expect(answer.className).not.toContain("mokun-prose-body");
      const heading = screen.getByText("Ergebnis");
      expect(heading.style.fontFamily).toContain("Mokun Prose");
      expect(heading.className).toContain("mokun-prose-body");
    });

    it("keeps the Chat bubble and answer in the serif", () => {
      const container = renderOn("chat");
      const bubble = screen.getByText("Bitte prüfe den Build");
      expect(bubble.style.fontFamily).toContain("Mokun Prose");
      expect(bubble.style.fontSize).toBe("14px");
      expect(bubble.className).toContain("mokun-prose-body");
      const answer = container.querySelector('[data-role="markdown"]') as HTMLElement;
      expect(answer.style.fontFamily).toContain("Mokun Prose");
      expect(answer.style.fontSize).toBe("14px");
      expect(screen.getByText("Ergebnis").className).toBe("");
    });
  });

  describe("files-changed card", () => {
    const turn = {
      ...base,
      id: "a1",
      role: "assistant",
      text: "Fixed it.",
      turnPresentation: withGroups({
        turnId: "t1",
        startedAt: 1,
        steps: [
          {
            id: "s1",
            kind: "tool",
            phase: "completed",
            title: "Edited a.ts",
            summary: "Edited a.ts",
            icon: "write"
          }
        ],
        filesChanged: {
          files: [{ path: "a.ts", displayName: "a.ts", additions: 3, deletions: 1 }],
          totalAdditions: 3,
          totalDeletions: 1
        }
      })
    };
    const renderOn = (surface: ChatSurface): void => {
      render(
        <ChatSurfaceContext.Provider value={surface}>
          <MessageRows mode="light" messages={[turn as never]} />
        </ChatSurfaceContext.Provider>
      );
    };

    it("shows below the answer in the Code tab", () => {
      renderOn("code");
      expect(screen.getByText("1 file changed")).toBeDefined();
    });

    it("is left out of the Chat tab, which creates artifacts instead", () => {
      renderOn("chat");
      expect(screen.queryByText("1 file changed")).toBeNull();
    });
  });

  it("renders a committed answer's source links as the runtime stored them", () => {
    const a = "https://www.kites.example/guide/";
    const b = "https://tides.example/report";
    // Expected strings of the runtime's `citation-marker-links.test.ts`.
    const one = `[1](<${a}>)`;
    const two = `[2](<${b}>)`;
    const { container } = render(
      <MessageRows
        mode="light"
        messages={[
          {
            ...base,
            id: "a1",
            role: "assistant",
            text: `Lift ${one}. Tide ${two}.${one}${two} See [3] and x[1].`,
            citations: [{ url: a, title: "Kite guide" }, { url: b }]
          }
        ]}
      />
    );
    const prose = container.querySelector(".mokun-markdown") ?? container;
    expect(screen.getAllByRole("link", { name: "Source 1" })).toHaveLength(2);
    expect(screen.getAllByRole("link", { name: "Source 2" })).toHaveLength(2);
    expect(prose.textContent).toContain("See [3] and x[1].");
    expect(prose.textContent).not.toContain("](");
  });
});
