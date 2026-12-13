// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ActiveToolsSettings } from "./ActiveToolsSettings.js";

const GROUPS = [
  {
    id: "files",
    label: "Files",
    tools: [
      { name: "read_notes", tokens: 1000 },
      { name: "write_notes", tokens: 1500 }
    ]
  },
  { id: "tasks", label: "Tasks", tools: [{ name: "plan_steps", tokens: 1 }] }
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
    expect(screen.getByTestId("active-tools-total").textContent).toBe("2.5k tokens of 2.5k tokens");

    fireEvent.click(screen.getByRole("switch", { name: "read_notes" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledWith({
      theme: "dark",
      chatDisabledTools: ["plan_steps", "read_notes"]
    });
    expect(screen.getByTestId("active-tools-total").textContent).toBe("1.5k tokens of 2.5k tokens");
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
});
