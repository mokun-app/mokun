// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { McpView, type McpActions } from "./McpView.js";
import type { McpBundleActions, McpBundlePreview } from "./mcp-bundle-model.js";
import { readMcpBundlePreview } from "./mcp-bundle-model.js";

const listActions: McpActions = {
  list: async () => [],
  toggle: async () => true,
  reconnect: async () => true,
  update: async () => true,
  setDisabledTools: async () => true,
  addJson: async () => true,
  remove: async () => true,
  connectors: async () => []
};

const read = readMcpBundlePreview({
  digest: "d1",
  name: "notes-server",
  displayName: "Notes Server",
  version: "1.2.0",
  description: "Reads notes.",
  author: "Ada Example",
  userConfig: [
    { key: "token", type: "string", title: "Token", required: true, sensitive: true },
    { key: "verbose", type: "boolean", title: "Verbose", default: true }
  ],
  tools: [{ name: "list_notes" }],
  installed: true
});
if (!read) throw new Error("fixture");
const preview: McpBundlePreview = read;

function openBundle(install: McpBundleActions["install"]): void {
  const bundleActions: McpBundleActions = {
    pick: async () => ({ token: "t1", preview }),
    install
  };
  render(<McpView mode="light" actions={listActions} bundleActions={bundleActions} />);
  fireEvent.click(screen.getByRole("button", { name: /Add/ }));
}

describe("MCP bundle install", () => {
  it("previews, holds Install for a required answer and installs typed answers", async () => {
    const install = vi.fn<McpBundleActions["install"]>(async () => ({ success: true }));
    openBundle(install);
    fireEvent.click(await screen.findByRole("button", { name: "Open an MCP bundle" }));
    expect(await screen.findByText("Notes Server")).toBeTruthy();
    expect(screen.getByText("Version 1.2.0 · Ada Example")).toBeTruthy();
    expect(screen.getByText("Tools: list_notes")).toBeTruthy();
    expect(screen.getByText("Replaces the installed version.")).toBeTruthy();
    const installButton = screen.getByRole("button", { name: "Install" }) as HTMLButtonElement;
    expect(installButton.disabled).toBe(true);
    const token = screen.getByLabelText("Token *") as HTMLInputElement;
    expect(token.type).toBe("password");
    fireEvent.change(token, { target: { value: "s3cret" } });
    expect(installButton.disabled).toBe(false);
    fireEvent.click(installButton);
    await waitFor(() => expect(install).toHaveBeenCalledTimes(1));
    expect(install.mock.calls[0]?.[0]).toEqual({
      token: "t1",
      digest: "d1",
      userConfig: { token: "s3cret", verbose: true },
      scope: "project"
    });
    await waitFor(() => expect(screen.queryByText("Notes Server")).toBeNull());
  });

  it("shows an install failure in the card and keeps it open", async () => {
    openBundle(async () => ({ success: false, error: "Archive changed." }));
    fireEvent.click(await screen.findByRole("button", { name: "Open an MCP bundle" }));
    fireEvent.change(await screen.findByLabelText("Token *"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    expect(await screen.findByText("Archive changed.")).toBeTruthy();
    expect(screen.getByText("Notes Server")).toBeTruthy();
  });
});
