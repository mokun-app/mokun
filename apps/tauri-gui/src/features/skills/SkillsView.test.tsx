// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SkillsView, readSkillEntry, type SkillActions } from "./SkillsView.js";
import type { RegistryActions } from "./SkillRegistryBrowse.js";

const entries = [
  {
    id: "review",
    name: "Review",
    description: "Reviews diffs",
    slashCommand: "/review",
    source: "builtin"
  },
  { id: "plan", name: "Plan", description: "Plans work" }
];

function actions(overrides: Partial<SkillActions> = {}): SkillActions {
  return {
    list: async () => entries,
    deleteSkill: async () => true,
    ...overrides
  };
}

function registryActions(overrides: Partial<RegistryActions> = {}): RegistryActions {
  return {
    search: async () => ({
      skills: [],
      pagination: { currentPage: 1, pageSize: 20, totalPages: 1, totalCount: 0 }
    }),
    getDetail: async () => ({ description: null, audits: [] }),
    install: async () => ({ success: true, skillId: "installed-skill" }),
    ...overrides
  };
}

describe("SkillsView", () => {
  it("re-lists when the runtime's skillsVersion changes, not on the first value", async () => {
    const list = vi.fn(async () => entries);
    // One actions object, as the app passes: a new one per render would re-list on its own.
    const stable = { ...actions(), list };
    const registry = registryActions();
    const view = (version: number) => (
      <SkillsView
        mode="light"
        actions={stable}
        registryActions={registry}
        skillsVersion={version}
      />
    );
    const { rerender } = render(view(1));
    await screen.findByText("Review");
    const initial = list.mock.calls.length;
    rerender(view(1));
    expect(list.mock.calls.length).toBe(initial);
    rerender(view(2));
    await waitFor(() => expect(list.mock.calls.length).toBe(initial + 1));
  });

  it("lists skills without a per-skill switch and filters locally", async () => {
    render(<SkillsView mode="light" actions={actions()} registryActions={registryActions()} />);
    expect(await screen.findByText("Review")).toBeDefined();
    expect(screen.getByText("/review").tagName).toBe("CODE");
    expect(screen.queryByLabelText("Enable skill Review")).toBeNull();
    fireEvent.change(screen.getByLabelText("Filter skills"), { target: { value: "plan" } });
    expect(screen.queryByText("Review")).toBeNull();
    expect(screen.getByText("Plan")).toBeDefined();
  });

  it("validates entries defensively", () => {
    expect(readSkillEntry({ id: "x", name: "N", description: "d" })?.id).toBe("x");
    expect(readSkillEntry({ id: "x", name: "N" })).toBeNull();
    expect(readSkillEntry(null)).toBeNull();
  });

  it("deletes an installed skill through the canonical owner", async () => {
    const deleteSkill = vi.fn(async () => true);
    render(
      <SkillsView
        mode="light"
        actions={actions({ deleteSkill })}
        registryActions={registryActions()}
      />
    );
    await screen.findByText("Review");
    fireEvent.click(screen.getByLabelText("Delete skill Review"));
    expect(deleteSkill).not.toHaveBeenCalled();
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete skill" })
    );
    await waitFor(() => expect(deleteSkill).toHaveBeenCalledWith("review"));
  });

  it("switches to the Browse tab and shows the registry", async () => {
    const search = vi.fn(async () => ({
      skills: [
        {
          id: "acme/agent-kit/helper",
          namespace: "acme/agent-kit",
          slug: "helper",
          displayName: "Helper",
          installs: 1200,
          gitUrl: "https://github.com/acme/agent-kit",
          webUrl: "https://skills.sh/acme/agent-kit/helper"
        }
      ],
      pagination: { currentPage: 1, pageSize: 20, totalPages: 1, totalCount: 1 }
    }));
    render(
      <SkillsView mode="light" actions={actions()} registryActions={registryActions({ search })} />
    );
    await screen.findByText("Review");
    fireEvent.click(screen.getByRole("button", { name: "Browse" }));
    expect(await screen.findByText("Helper")).toBeDefined();
    expect(screen.getByText("1 skill")).toBeDefined();
    expect(screen.getByText("acme/agent-kit")).toBeDefined();
    expect(screen.getByLabelText("1200 installs")).toBeDefined();
  });

  it("installs a registry skill after the security acknowledgement", async () => {
    const install = vi.fn(async () => ({ success: true, skillId: "reg-1" }));
    const getDetail = vi.fn(async () => ({
      description: "Draws tidy charts.",
      audits: [
        { provider: "Scanner One", status: "pass" as const, summary: "" },
        { provider: "Scanner Two", status: "fail" as const, summary: "Flagged a download" }
      ]
    }));
    const search = vi.fn(async () => ({
      skills: [
        {
          id: "acme/agent-kit/helper",
          namespace: "acme/agent-kit",
          slug: "helper",
          displayName: "Helper",
          installs: 1200,
          gitUrl: "https://github.com/acme/agent-kit",
          webUrl: "https://skills.sh/acme/agent-kit/helper"
        }
      ],
      pagination: { currentPage: 1, pageSize: 20, totalPages: 1, totalCount: 1 }
    }));
    render(
      <SkillsView
        mode="light"
        actions={actions()}
        registryActions={registryActions({ search, install, getDetail })}
      />
    );
    await screen.findByText("Review");
    fireEvent.click(screen.getByRole("button", { name: "Browse" }));
    fireEvent.click(await screen.findByText("Helper"));
    expect(await screen.findByText("Draws tidy charts.")).toBeDefined();
    expect(screen.getByText("Scanner Two")).toBeDefined();
    expect(screen.getByText("Failed")).toBeDefined();
    expect(screen.getByText("Flagged a download")).toBeDefined();
    fireEvent.click(await screen.findByLabelText("Install skill"));
    const ack = await screen.findByLabelText("I understand and will review the skill contents");
    fireEvent.click(ack);
    fireEvent.click(screen.getByLabelText("Confirm install skill"));
    await waitFor(() =>
      expect(install).toHaveBeenCalledWith({
        namespace: "acme/agent-kit",
        slug: "helper",
        scope: "global",
        acknowledgedRisks: true
      })
    );
  });

  it("exports a non-builtin skill through the save-dialog bridge", async () => {
    const exportSkill = vi.fn(async () => ({ success: true }));
    render(
      <SkillsView
        mode="light"
        actions={actions()}
        registryActions={registryActions()}
        exportSkill={exportSkill}
      />
    );
    await screen.findByText("Review");
    // Built-in skills have no export affordance.
    expect(screen.queryByLabelText("Export skill Review")).toBeNull();
    fireEvent.click(screen.getByLabelText("Export skill Plan"));
    await waitFor(() => expect(exportSkill).toHaveBeenCalledWith("plan"));
  });
});
