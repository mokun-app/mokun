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
    comments: { list: [], onShow: () => {}, onRemove: () => {} },
    ...overrides
  };
}

describe("ComposerContextStrip", () => {
  it("renders nothing when nothing goes with the message", () => {
    const { container } = render(<ComposerContextStrip {...strip()} />);
    expect(container.firstChild).toBeNull();
  });

  it("holds the comments on changed lines in one chip", () => {
    const onShow = vi.fn();
    const onRemove = vi.fn();
    const comment = (id: number, path: string) => ({
      id,
      place: { path, line: id, kind: "added" as const, code: "x" },
      text: "Shorter"
    });
    const list = [comment(1, "src/color.ts"), comment(2, "src/color.ts")];
    const { rerender } = render(
      <ComposerContextStrip {...strip({ comments: { list, onShow, onRemove } })} />
    );
    fireEvent.click(screen.getByRole("button", { name: "2 comments on color.ts" }));
    expect(onShow).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove comments" }));
    expect(onRemove).toHaveBeenCalled();
    const spread = [...list, comment(3, "src/map.ts")];
    rerender(<ComposerContextStrip {...strip({ comments: { list: spread, onShow, onRemove } })} />);
    expect(screen.getByText("3 comments")).toBeDefined();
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

  it("draws skills and connectors as quiet as the project chip, each with its own icon", () => {
    render(
      <ComposerContextStrip
        {...strip({
          activeSkillNames: ["Alpha"],
          pickers: { ...pickers, pinnedMcpServers: new Set(["github"]) },
          projectTag: {
            mode: "light",
            project: { id: "p1", name: "Garden", icon: "folder", color: "orange" },
            loadInstructions: () => Promise.resolve(null),
            onOpen: () => {}
          }
        })}
      />
    );
    const project = screen.getByText("Garden").closest("button");
    const skills = screen.getByRole("button", { name: "Skills" });
    const connectors = screen.getByRole("button", { name: "Connectors" });
    expect(screen.getByText("Alpha")).toBeDefined();
    for (const chip of [skills, connectors]) {
      expect(chip.style.background).toBe(project?.style.background);
      expect(chip.style.color).toBe(project?.style.color);
    }
    expect(connectors.querySelector("[data-icon='mcp']")).not.toBeNull();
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
