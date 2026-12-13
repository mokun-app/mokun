// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import type { ChatStepView } from "../../domain/presentation.js";
import { MessageRows } from "./MessageRows.js";
import { SubAgentRailProvider, SubAgentRailRow } from "./SubAgentRailRow.js";

const run = (extra: Record<string, unknown>) => ({
  agentId: "a1",
  name: "Latte",
  agentType: "explore",
  title: "Map the call sites",
  brief: "Map the call sites",
  status: "running",
  startedAt: 1_000,
  steps: [],
  ...extra
});

const startRow = (extra: Record<string, unknown>) => ({
  id: "s1",
  order: 2,
  role: "system",
  text: "▶ Sub-agent started: Latte — Map the call sites",
  createdAt: 2,
  subAgentRun: run(extra)
});

const spawnStep = {
  id: "t1",
  kind: "tool",
  phase: "running",
  title: "Sub-agent Latte",
  toolCallId: "call-1",
  subAgentId: "a1"
} as unknown as ChatStepView;

function railRow(messages: unknown[]) {
  return render(
    <ul>
      <SubAgentRailProvider messages={messages} roster={[]}>
        <SubAgentRailRow
          mode="light"
          chatFontSize={14}
          agentId="a1"
          steps={[spawnStep]}
          phase="running"
        />
      </SubAgentRailProvider>
    </ul>
  );
}

describe("SubAgentRailRow", () => {
  it("draws the run record spawned by its tool call as the accordion row", () => {
    const { container } = railRow([startRow({ spawnToolCallId: "call-1" })]);
    expect(container.querySelector('[data-role="sub-agent"]')?.getAttribute("data-status")).toBe(
      "running"
    );
    expect(container.textContent).toContain("Latte");
  });

  it("shows a placeholder with the fallback cup until the record arrives", () => {
    const { container } = railRow([]);
    expect(container.querySelector('[data-role="sub-agent"]')).toBeNull();
    expect(container.querySelector('[data-role="sub-agent-icon"]')).toBeTruthy();
    expect(container.textContent).not.toContain("Sub-agent");
  });
});

describe("standalone run row", () => {
  it("skips a run that its rail row draws and keeps one without a spawn call", () => {
    const anchored = render(
      <MessageRows mode="light" chatFontSize={14} messages={[startRow({ spawnToolCallId: "c" })]} />
    );
    expect(anchored.container.querySelector('[data-role="sub-agent"]')).toBeNull();
    const legacy = render(<MessageRows mode="light" chatFontSize={14} messages={[startRow({})]} />);
    expect(legacy.container.querySelector('[data-role="sub-agent"]')).toBeTruthy();
  });
});
