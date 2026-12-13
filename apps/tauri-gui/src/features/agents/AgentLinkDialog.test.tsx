// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { AgentDeepLink } from "../../app/use-agent-deep-link.js";
import type { AgentView } from "../../domain/agents.js";
import { AgentLinkDialog } from "./AgentLinkDialog.js";

const agent = { name: "morning", title: "Morning overview" } as AgentView;

function link(overrides: Partial<AgentDeepLink> = {}): AgentDeepLink {
  return {
    pending: null,
    notice: null,
    confirm: vi.fn(),
    cancel: vi.fn(),
    dismissNotice: vi.fn(),
    showNotice: vi.fn(),
    ...overrides
  };
}

describe("AgentLinkDialog", () => {
  it("asks which agent and what text the link sends, with Cancel as the default", () => {
    const l = link({ pending: { agent, text: "only the urgent", needsTrust: false } });
    render(<AgentLinkDialog mode="light" link={l} />);
    expect(screen.getByText("Start “Morning overview”?")).toBeDefined();
    expect(screen.getByText(/Text it sends: only the urgent/)).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Start automation" }));
    expect(l.confirm).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(l.cancel).toHaveBeenCalled();
  });

  it("explains a link that started nothing", () => {
    const l = link({ notice: "No automation named “ghost” was found." });
    render(<AgentLinkDialog mode="dark" link={l} />);
    expect(screen.getByText("No automation named “ghost” was found.")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(l.dismissNotice).toHaveBeenCalled();
  });

  it("draws nothing when there is nothing to say", () => {
    const { container } = render(<AgentLinkDialog mode="light" link={link()} />);
    expect(container.textContent).toBe("");
  });
});
