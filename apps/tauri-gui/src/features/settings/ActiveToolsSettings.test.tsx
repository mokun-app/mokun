// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ActiveToolsSettings } from "./ActiveToolsSettings.js";

const GROUPS = [
  {
    id: "files",
    label: "Files",
    tools: [
      { name: "read_notes", tokens: 1000, defaultDeferred: false, active: true },
      { name: "write_notes", tokens: 1500, defaultDeferred: false, active: true }
    ]
  },
  {
    id: "tasks",
    label: "Tasks",
    tools: [{ name: "plan_steps", tokens: 1, defaultDeferred: false, active: true }]
  },
  {
    id: "extra",
    label: "Extra",
    tools: [{ name: "make_chart", tokens: 2000, defaultDeferred: true, active: false }]
  }
];

afterEach(cleanup);

/** The runtime's catalog for what `save` stored last: it decides `active` and the totals. */
function runtime(initial: Record<string, unknown>) {
  let record = initial;
  const save = vi.fn(async (next: Record<string, unknown>) => {
    record = next;
  });
  const loadCatalog = vi.fn(async () => {
    const off = (record.chatDisabledTools ?? []) as string[];
    const on = (record.chatEnabledTools ?? []) as string[];
    const groups = GROUPS.map((group) => ({
      ...group,
      tools: group.tools.map((tool) => ({
        ...tool,
        active: on.includes(tool.name) || (tool.active && !off.includes(tool.name))
      }))
    }));
    const tools = groups.flatMap((group) => group.tools);
    const sum = (list: typeof tools) => list.reduce((total, tool) => total + tool.tokens, 0);
    return {
      groups,
      onboarding: [],
      tokensOn: sum(tools.filter((tool) => tool.active)),
      tokensAll: sum(tools)
    };
  });
  return { loadCatalog, save, load: vi.fn(async () => record) };
}

describe("ActiveToolsSettings", () => {
  it("shows one card per group, the totals and saves a switch sorted", async () => {
    const actions = runtime({ theme: "dark", chatDisabledTools: ["plan_steps"] });
    const { save } = actions;
    render(<ActiveToolsSettings mode="light" actions={actions} />);
    expect(await screen.findByText("read_notes")).toBeDefined();
    expect(screen.getByText("1000 tokens")).toBeDefined();
    expect(screen.getByText("1 token")).toBeDefined();
    expect(screen.getByTestId("active-tools-total").textContent).toBe("2.5k tokens of 4.5k tokens");

    fireEvent.click(screen.getByRole("switch", { name: "read_notes" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledWith(expect.anything(), {
      chatDisabledTools: ["plan_steps", "read_notes"],
      chatEnabledTools: []
    });
    await waitFor(() =>
      expect(screen.getByTestId("active-tools-total").textContent).toBe(
        "1.5k tokens of 4.5k tokens"
      )
    );
  });

  it("pins a default-deferred tool on and writes no entry when it goes back to default", async () => {
    const actions = runtime({});
    const { save } = actions;
    render(<ActiveToolsSettings mode="light" actions={actions} />);
    const chart = await screen.findByRole("switch", { name: "make_chart" });
    expect(chart.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(chart);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenLastCalledWith(expect.anything(), {
      chatDisabledTools: [],
      chatEnabledTools: ["make_chart"]
    });
    await waitFor(() => expect(actions.loadCatalog).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole("switch", { name: "make_chart" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save).toHaveBeenLastCalledWith(expect.anything(), { chatEnabledTools: [] });
  });

  it("shows the failure instead of the list", async () => {
    render(
      <ActiveToolsSettings
        mode="light"
        actions={{
          loadCatalog: vi.fn().mockResolvedValue({ error: "runtime offline" }),
          load: vi.fn().mockResolvedValue({}),
          save: vi.fn()
        }}
      />
    );
    expect(await screen.findByText("runtime offline")).toBeDefined();
  });

  it("offers no switch when the settings cannot be read", async () => {
    const save = vi.fn();
    render(
      <ActiveToolsSettings
        mode="light"
        actions={{
          loadCatalog: vi.fn().mockResolvedValue({ groups: GROUPS, onboarding: [] }),
          load: vi.fn().mockResolvedValue(null),
          save
        }}
      />
    );
    expect(
      await screen.findByText("The runtime did not return the settings record.")
    ).toBeDefined();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });
});
