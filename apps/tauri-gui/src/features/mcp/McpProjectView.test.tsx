// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { McpView, type McpActions, type McpServerEntry } from "./McpView.js";

const rows: McpServerEntry[] = [
  { name: "calendar", transport: "http", enabled: true, scope: "global", bundled: false },
  {
    name: "mail",
    transport: "http",
    enabled: true,
    projectEnabled: false,
    scope: "global",
    bundled: false
  },
  { name: "dormant", transport: "http", enabled: false, scope: "global", bundled: false },
  { name: "local", transport: "stdio", enabled: true, scope: "project", bundled: false },
  {
    name: "cursor-db",
    transport: "stdio",
    enabled: true,
    scope: "project",
    readOnly: true,
    sourcePath: ".cursor/mcp.json",
    bundled: false
  }
];

function actions(toggle: McpActions["toggle"]): McpActions {
  return {
    list: async () => structuredClone(rows),
    toggle,
    reconnect: async () => true,
    update: async () => true,
    setDisabledTools: async () => true,
    addJson: async () => true,
    remove: async () => true,
    connectors: async () => [
      {
        id: "g",
        name: "g",
        title: "GitHub",
        subtitle: "",
        vendor: "",
        auth: "",
        kind: "",
        json: "{}",
        installed: false
      }
    ]
  };
}

describe("McpView in a project", () => {
  it("lists every server with a project-meaning switch, no catalog and no row link", async () => {
    const toggle = vi.fn(async () => true);
    render(<McpView mode="light" actions={actions(toggle)} projectScope />);
    expect(await screen.findByText("In this project")).toBeTruthy();
    expect(screen.queryByText("GitHub")).toBeNull();
    expect(screen.getByText("Off in the app")).toBeTruthy();
    const mail = screen.getByRole("switch", { name: "Enable connector mail" });
    expect(mail.getAttribute("aria-checked")).toBe("false");
    expect(
      (screen.getByRole("switch", { name: "Enable connector dormant" }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    fireEvent.click(mail);
    await waitFor(() => expect(toggle).toHaveBeenCalledWith("mail", true, "project"));
    await waitFor(() => expect(mail.getAttribute("aria-checked")).toBe("true"));
  });

  it("offers edit and delete only on the project's own editable servers", async () => {
    render(<McpView mode="light" actions={actions(async () => true)} projectScope />);
    await screen.findByText("local");
    expect(screen.queryByLabelText("Edit connector local")).not.toBeNull();
    expect(screen.queryByLabelText("Edit connector cursor-db")).toBeNull();
    expect(screen.queryByLabelText("Remove connector cursor-db")).toBeNull();
    expect(screen.queryByLabelText("Edit connector calendar")).toBeNull();
  });

  it("the app page switches the server itself with scope global", async () => {
    const toggle = vi.fn(async () => true);
    render(<McpView mode="light" actions={actions(toggle)} />);
    const calendar = await screen.findByRole("switch", { name: "Enable connector calendar" });
    fireEvent.click(calendar);
    await waitFor(() => expect(toggle).toHaveBeenCalledWith("calendar", false, "global"));
  });
});
