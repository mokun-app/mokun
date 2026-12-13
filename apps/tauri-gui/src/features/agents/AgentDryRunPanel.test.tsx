// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { AgentRunView } from "../../domain/agents.js";
import { AgentDryRunPanel, type AgentDryRunPanelProps } from "./AgentDryRunPanel.js";

afterEach(cleanup);

const run: AgentRunView = {
  sessionId: "s1",
  agent: "mail",
  trigger: "test",
  status: "completed",
  startedAt: 1,
  quiet: false,
  dryRun: true,
  wouldDo: [
    {
      tool: "workspace_write",
      label: "Write report.md",
      access: "write",
      rule: "Write",
      argsSummary: ""
    },
    {
      tool: "mcp_mail_send",
      label: "Send mail",
      rule: "mcp__mail__send",
      argsSummary: "to a@example.org"
    }
  ],
  neededGrants: ["mcp__mail__list"]
};

function panel(patch: Partial<AgentDryRunPanelProps> = {}) {
  return (
    <AgentDryRunPanel
      mode="light"
      run={run}
      pending={false}
      missing={[]}
      labelOf={(rule) => rule}
      locked={false}
      addedToForm={false}
      ask={undefined}
      onAllowAll={() => undefined}
      onReview={() => undefined}
      onOpenChat={() => undefined}
      {...patch}
    />
  );
}

describe("AgentDryRunPanel", () => {
  it("lists a skipped MCP call as Would call with its arguments, and a built-in write with its access", () => {
    render(panel());
    expect(screen.getByText("Would call Send mail")).toBeDefined();
    expect(screen.getByText("to a@example.org")).toBeDefined();
    expect(screen.getByText("Write report.md")).toBeDefined();
    expect(screen.getAllByRole("img")).toHaveLength(1);
  });

  it("shows the open question right there with two answers and the arguments under it", async () => {
    const onAnswer = vi.fn(async () => null);
    render(
      panel({
        pending: true,
        ask: {
          waiting: {
            sessionId: "s1",
            agent: "mail",
            title: "Mail",
            projectId: "",
            toolLabel: "Send mail"
          },
          ask: { hint: "reads", argsSummary: "inbox, 10 newest" },
          onAnswer
        }
      })
    );
    expect(screen.getByText("Simulation: run Send mail for real?")).toBeDefined();
    expect(screen.getByText("The connector says it only reads.")).toBeDefined();
    expect(screen.getByText("inbox, 10 newest")).toBeDefined();
    expect(screen.queryByRole("button", { name: /Always/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Run for real" }));
    await waitFor(() => expect(onAnswer).toHaveBeenCalledWith("run"));
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    await waitFor(() => expect(onAnswer).toHaveBeenCalledWith("skip"));
  });

  it("shows the runtime's refusal under the question", async () => {
    render(
      panel({
        pending: true,
        ask: {
          waiting: { sessionId: "s1", agent: "mail", title: "Mail", projectId: "" },
          ask: {},
          onAnswer: async () => "That question has already moved on."
        }
      })
    );
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(await screen.findByText("That question has already moved on.")).toBeDefined();
  });
});
