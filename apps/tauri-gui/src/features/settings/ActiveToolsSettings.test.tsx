// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ActiveToolsSettings } from "./ActiveToolsSettings.js";

const GROUPS = [
  {
    id: "files",
    label: "Files",
    tools: [
      { name: "read_notes", tokens: 1000, defaultDeferred: false },
      { name: "write_notes", tokens: 1500, defaultDeferred: false }
    ]
  },
  {
    id: "tasks",
    label: "Tasks",
    tools: [{ name: "plan_steps", tokens: 1, defaultDeferred: false }]
  },
  {
    id: "extra",
    label: "Extra",
    tools: [{ name: "make_chart", tokens: 2000, defaultDeferred: true }]
  }
];

afterEach(cleanup);

describe("ActiveToolsSettings", () => {
  it("shows one card per group, the totals and saves a switch sorted", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(
      <ActiveToolsSettings
        mode="light"
        actions={{
          loadCatalog: vi.fn().mockResolvedValue({ groups: GROUPS }),
          load: vi.fn().mockResolvedValue({ theme: "dark", chatDisabledTools: ["plan_steps"] }),
          save
        }}
      />
    );
    expect(await screen.findByText("read_notes")).toBeDefined();
    expect(screen.getByText("1000 tokens")).toBeDefined();
    expect(screen.getByText("1 token")).toBeDefined();
    expect(screen.getByTestId("active-tools-total").textContent).toBe("2.5k tokens of 4.5k tokens");

    fireEvent.click(screen.getByRole("switch", { name: "read_notes" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledWith({
      theme: "dark",
      chatDisabledTools: ["plan_steps", "read_notes"],
      chatEnabledTools: []
    });
    expect(screen.getByTestId("active-tools-total").textContent).toBe("1.5k tokens of 4.5k tokens");
  });

  it("pins a default-deferred tool on and writes no entry when it goes back to default", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(
      <ActiveToolsSettings
        mode="light"
        actions={{
          loadCatalog: vi.fn().mockResolvedValue({ groups: GROUPS }),
          load: vi.fn().mockResolvedValue({}),
          save
        }}
      />
    );
    const chart = await screen.findByRole("switch", { name: "make_chart" });
    expect(chart.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(chart);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenLastCalledWith({
      chatDisabledTools: [],
      chatEnabledTools: ["make_chart"]
    });
    fireEvent.click(screen.getByRole("switch", { name: "make_chart" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save).toHaveBeenLastCalledWith({ chatDisabledTools: [], chatEnabledTools: [] });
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
          loadCatalog: vi.fn().mockResolvedValue({ groups: GROUPS }),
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
