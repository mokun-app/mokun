// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ComposerContextStrip, type ComposerContextStripProps } from "./ComposerContextStrip.js";
import type { ComposerPickers } from "./use-composer-pickers.js";

const pickers: ComposerPickers = {
  open: null,
  toggle: () => {},
  close: () => {},
  skills: [],
  mcpServers: [],
  pinnedMcpServers: new Set(),
  toggleMcpServer: () => {},
  invokeSkill: () => {}
};

function strip(overrides: Partial<ComposerContextStripProps> = {}): ComposerContextStripProps {
  return {
    mode: "light",
    pickers,
    folder: null,
    skillsAndMcp: true,
    pinsEditable: true,
    activeSkillNames: [],
    attachments: { drafts: [], onRetry: () => {}, onRemove: () => {} },
    command: null,
    ...overrides
  };
}

describe("ComposerContextStrip", () => {
  it("renders nothing when nothing goes with the message", () => {
    const { container } = render(<ComposerContextStrip {...strip()} />);
    expect(container.firstChild).toBeNull();
  });

  it("lists the chips in a fixed order and removes an attachment", () => {
    const onRemove = vi.fn();
    render(
      <ComposerContextStrip
        {...strip({
          pickers: {
            ...pickers,
            pinnedMcpServers: new Set(["github"])
          },
          activeSkillNames: ["Alpha"],
          folder: { mode: "light", path: "/Users/me/Reports", onShow: () => {} },
          command: { id: "review", detail: "Find bugs", onRemove: () => {} },
          attachments: {
            drafts: [
              {
                clientId: "d1",
                label: "scan.pdf",
                status: "ready",
                ipcId: "doc-1",
                summary: {
                  id: "doc-1",
                  label: "scan.pdf",
                  kind: "document",
                  status: "limited",
                  limitation: { code: "partial", message: "Only 10 pages were read" }
                }
              }
            ],
            onRetry: () => {},
            onRemove
          }
        })}
      />
    );
    const chips = Array.from(
      screen.getByRole("list", { name: "Context for this message" }).children,
      (item) => item.textContent ?? ""
    );
    expect(chips.map((text) => text.replace(/[-]/g, "").trim())).toEqual([
      expect.stringContaining("Reports"),
      expect.stringContaining("Alpha"),
      expect.stringContaining("1 connector"),
      expect.stringContaining("/review"),
      expect.stringContaining("scan.pdf")
    ]);
    // A limited attachment is a warning chip with the reason on its label.
    expect(screen.getByLabelText("Limited: Only 10 pages were read")).toBeDefined();
    fireEvent.click(screen.getByLabelText("Remove scan.pdf"));
    expect(onRemove).toHaveBeenCalledWith("d1");
  });

  it("shows a skill working this turn", () => {
    const { container } = render(
      <ComposerContextStrip {...strip({ activeSkillNames: ["Alpha"] })} />
    );
    expect(screen.getByRole("button", { name: "Skills" })).toBeDefined();
    expect(container.querySelector("[data-live-skills]")).not.toBeNull();
    expect(screen.getByText("Alpha")).toBeDefined();
  });

  it("drops skills and MCP chips on a surface that does not offer them", () => {
    render(
      <ComposerContextStrip
        {...strip({
          skillsAndMcp: false,
          pickers: { ...pickers, pinnedMcpServers: new Set(["github"]) },
          activeSkillNames: ["Alpha", "Beta"],
          command: { id: "plan", detail: "", onRemove: () => {} }
        })}
      />
    );
    expect(screen.queryByRole("button", { name: "Skills" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Connectors" })).toBeNull();
    expect(screen.getByText("/plan")).toBeDefined();
  });
});
