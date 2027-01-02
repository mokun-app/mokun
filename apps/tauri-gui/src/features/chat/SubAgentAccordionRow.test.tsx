// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MessageRows } from "./MessageRows.js";
import { SubAgentInspectorProvider } from "./sub-agent-inspector.js";

const row = (id: string, order: number, text: string, role = "system") => ({
  id,
  order,
  role,
  text,
  createdAt: 0
});

/** A restored run: the record on the start row, the consumed lines as `control`. */
const consumed = (id: string, order: number, text: string) => ({
  ...row(id, order, text),
  audience: "control"
});

const restored = (status: string) => ({
  ...row("s", 2, "▶ Sub-agent started: coder-1 — Fix auth"),
  subAgentRun: {
    agentId: "c1",
    name: "coder-1",
    agentType: "general",
    title: "Fix auth",
    brief: "Fix auth in the session guard and cover the regression with a test",
    status,
    startedAt: 1_000,
    ...(status === "running" ? { activity: "Editing the session guard" } : { endedAt: 2_000 }),
    steps: [{ id: "x", title: "Read auth.ts", phase: "completed", startedAt: 1_500 }]
  }
});

describe("SubAgentAccordionRow via MessageRows", () => {
  it("folds a running sub-agent into one card that opens its details in a dialog", () => {
    const { container } = render(
      <MessageRows
        mode="light"
        chatFontSize={14}
        messages={[
          row("u", 1, "Please fix auth", "user"),
          restored("running"),
          consumed("p", 3, "▸ [coder-1]: workspace_read(src/auth.ts)")
        ]}
      />
    );
    const card = container.querySelector('[data-role="sub-agent"]');
    expect(card?.getAttribute("data-status")).toBe("running");
    // Notices no longer render as loose system captions.
    expect(container.querySelectorAll('[data-role="system"]')).toHaveLength(0);
    expect(container.querySelector('[data-glyph="sonar"]')).toBeTruthy();
    const icon = container.querySelector('[data-role="sub-agent-icon"]');
    expect(icon?.getAttribute("src")).toBe("/sub-agent-icons/espresso.svg");
    expect(icon?.getAttribute("width")).toBe("30");
    // One live line on the card; steps stay in the dialog.
    expect(screen.getByText("Editing the session guard")).toBeTruthy();
    expect(screen.getByText(/^1 step · /)).toBeTruthy();
    expect(screen.queryByText("Read auth.ts")).toBeNull();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Fix auth, coder-1, General sub-agent, Running, Editing the session guard"
      })
    );
    const dialog = screen.getByRole("dialog", { name: "coder-1 details" });
    expect(
      dialog.textContent?.includes("Fix auth in the session guard and cover the regression")
    ).toBe(true);
    const steps = screen.getByRole("list", { name: "coder-1 steps" });
    expect(steps.textContent).toContain("Read auth.ts");
    expect(steps.querySelector('[data-pending="true"]')?.textContent).toContain(
      "Editing the session guard"
    );

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("renders a finished run with its terminal status and closes on Escape", () => {
    const { container } = render(
      <MessageRows
        mode="dark"
        chatFontSize={14}
        messages={[
          restored("failed"),
          consumed("p", 3, "▸ [coder-1]: workspace_read(src/auth.ts)"),
          consumed("e", 4, "✗ Sub-agent failed: coder-1")
        ]}
      />
    );
    expect(container.querySelector('[data-role="sub-agent"]')?.getAttribute("data-status")).toBe(
      "failed"
    );
    // A finished run is the compact row: small icon, "<title> · <outcome>", no card.
    expect(container.querySelector(".cx-sub-agent-card")).toBeNull();
    expect(container.querySelector('[data-role="sub-agent-icon"]')?.getAttribute("width")).toBe(
      "18"
    );
    expect(container.querySelector(".cx-sub-agent-compact")?.textContent).toContain(
      "Fix auth · Failed"
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Fix auth, coder-1, General sub-agent, Failed" })
    );
    const dialog = screen.getByRole("dialog", { name: "coder-1 details" });
    expect(dialog.querySelector('[data-pending="true"]')).toBeNull();
    expect(screen.getByRole("list", { name: "coder-1 steps" }).textContent).toContain(
      "Read auth.ts"
    );
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

const withRecord = (status: string, extra: Record<string, unknown> = {}) => ({
  id: "s",
  order: 1,
  role: "system",
  text: "▶ Sub-agent started: Cortado",
  createdAt: 0,
  subAgentRun: {
    agentId: "agent-7",
    name: "Cortado",
    icon: "cortado",
    agentType: "explore",
    title: "Map the auth flow",
    brief: "Map the auth flow end to end",
    status,
    startedAt: 1_000,
    endedAt: status === "running" ? undefined : 11_000,
    activity: "Reading session.ts",
    steps: [],
    ...extra
  }
});

describe("SubAgentAccordionRow opening", () => {
  it("opens the agent in the inspector when it is shown, not in a dialog", () => {
    const open = vi.fn();
    render(
      <SubAgentInspectorProvider shown open={open} stop={vi.fn()}>
        <MessageRows mode="light" chatFontSize={14} messages={[withRecord("completed")]} />
      </SubAgentInspectorProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: /Map the auth flow, Cortado/ }));
    expect(open).toHaveBeenCalledWith("agent-7");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("falls back to the dialog while the inspector is collapsed", () => {
    const open = vi.fn();
    render(
      <SubAgentInspectorProvider shown={false} open={open} stop={vi.fn()}>
        <MessageRows mode="light" chatFontSize={14} messages={[withRecord("completed")]} />
      </SubAgentInspectorProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: /Map the auth flow, Cortado/ }));
    expect(open).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Cortado details" })).toBeTruthy();
  });

  it("draws the run record's drink and mutes a stopped run", () => {
    const { container } = render(
      <MessageRows mode="light" chatFontSize={14} messages={[withRecord("interrupted")]} />
    );
    const icon = container.querySelector('[data-role="sub-agent-icon"]') as HTMLElement | null;
    expect(icon?.getAttribute("src")).toBe("/sub-agent-icons/cortado.svg");
    expect(icon?.style.opacity).toBe("0.5");
    expect(container.querySelector(".cx-sub-agent-compact")?.getAttribute("data-tone")).toBe(
      "stopped"
    );
    expect(container.querySelector(".cx-sub-agent-compact")?.textContent).toContain(
      "Map the auth flow · Stopped"
    );
  });
});
