// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SkillsView, type SkillActions } from "./SkillsView.js";
import type { RegistryActions } from "./SkillRegistryBrowse.js";
import type { SkillFileContent } from "./skill-files-model.js";

const files = [
  {
    name: "scripts",
    relativePath: "scripts",
    isDirectory: true,
    children: [{ name: "run.sh", relativePath: "scripts/run.sh", isDirectory: false }]
  },
  { name: "SKILL.md", relativePath: "SKILL.md", isDirectory: false }
];

const contents: Record<string, SkillFileContent> = {
  "SKILL.md": {
    relativePath: "SKILL.md",
    content: "# Plan skill\n\nSteps first.",
    isBinary: false,
    size: 26,
    truncated: false
  },
  "scripts/run.sh": {
    relativePath: "scripts/run.sh",
    content: "echo hi",
    isBinary: false,
    size: 7,
    truncated: false
  }
};

function actions(overrides: Partial<SkillActions> = {}): SkillActions {
  return {
    list: async () => [{ id: "plan", name: "Plan", description: "Plans work", source: "global" }],
    deleteSkill: async () => true,
    listFiles: async () => files,
    readFile: async (_id, path) => contents[path] ?? null,
    ...overrides
  };
}

const registry: RegistryActions = {
  search: async () => ({
    skills: [],
    pagination: { currentPage: 1, pageSize: 20, totalPages: 1, totalCount: 0 }
  }),
  getDetail: async () => ({ description: null, audits: [] }),
  install: async () => ({ success: true, skillId: "x" })
};

describe("SkillDetailView", () => {
  it("opens from the row, renders SKILL.md and switches files", async () => {
    const readFile = vi.fn(async (_id: string, path: string) => contents[path] ?? null);
    render(<SkillsView mode="light" actions={actions({ readFile })} registryActions={registry} />);
    fireEvent.click(await screen.findByText("Plans work"));

    expect(await screen.findByRole("heading", { name: "Plan skill" })).toBeDefined();
    expect(readFile).toHaveBeenCalledWith("plan", "SKILL.md");
    expect(screen.getByText("Personal · all chats")).toBeDefined();
    expect(screen.getByText("Auto-detected")).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: "Source" }));
    expect(screen.getByText(/# Plan skill/)).toBeDefined();

    fireEvent.click(screen.getByRole("treeitem", { name: "run.sh" }));
    expect(await screen.findByText("echo hi")).toBeDefined();
    expect(screen.queryByRole("group", { name: "Markdown view" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Skills" }));
    expect(await screen.findByLabelText("Filter skills")).toBeDefined();
  });

  it("has no per-skill switch and deletes after confirmation", async () => {
    const deleteSkill = vi.fn(async () => true);
    render(
      <SkillsView mode="light" actions={actions({ deleteSkill })} registryActions={registry} />
    );
    fireEvent.click(await screen.findByLabelText("Open skill Plan"));
    await screen.findByLabelText("Skill Plan");
    expect(screen.queryByLabelText("Enable skill Plan")).toBeNull();

    fireEvent.click(screen.getByLabelText("Delete skill Plan"));
    fireEvent.click(screen.getByRole("button", { name: "Delete skill" }));
    await waitFor(() => expect(deleteSkill).toHaveBeenCalledWith("plan"));
    expect(await screen.findByLabelText("Filter skills")).toBeDefined();
  });

  it("shows a size notice for binary files", async () => {
    render(
      <SkillsView
        mode="light"
        actions={actions({
          listFiles: async () => [
            { name: "logo.png", relativePath: "logo.png", isDirectory: false }
          ],
          readFile: async () => ({
            relativePath: "logo.png",
            content: null,
            isBinary: true,
            size: 2_048,
            truncated: false
          })
        })}
        registryActions={registry}
      />
    );
    fireEvent.click(await screen.findByText("Plans work"));
    expect(await screen.findByText("Binary file")).toBeDefined();
    expect(screen.getByText(/2\.0 KB/)).toBeDefined();
  });
});
