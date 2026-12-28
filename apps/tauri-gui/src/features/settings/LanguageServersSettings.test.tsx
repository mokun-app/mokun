// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LanguageServersSettings } from "./LanguageServersSettings.js";
import type { LspServerView } from "../../domain/settings-extras.js";

const servers: LspServerView[] = [
  {
    id: "typescript",
    label: "TypeScript",
    fileTypes: [".ts"],
    installed: false,
    relevantForWorkspace: true,
    linterOnly: false,
    installMethod: "npm"
  },
  {
    id: "eslint",
    label: "ESLint",
    fileTypes: [".js"],
    installed: true,
    source: "path",
    relevantForWorkspace: false,
    linterOnly: true,
    installMethod: "npm"
  }
];

describe("LanguageServersSettings", () => {
  it("lists servers, offers install only when needed, and refreshes after install", async () => {
    const list = vi
      .fn()
      .mockResolvedValueOnce(servers)
      .mockResolvedValueOnce(servers.map((s) => ({ ...s, installed: true })));
    const install = vi.fn().mockResolvedValue({ success: true, message: "Installed" });
    render(<LanguageServersSettings mode="light" actions={{ list, install }} />);
    expect(await screen.findByText("TypeScript")).toBeDefined();
    expect(screen.getByText("Ready")).toBeDefined();

    const installButtons = screen.getAllByText("Install");
    expect(installButtons).toHaveLength(1);
    fireEvent.click(installButtons[0]!);
    await waitFor(() => expect(install).toHaveBeenCalledWith("typescript"));
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  });

  it("keeps servers nobody uses here behind Show all", async () => {
    const zig: LspServerView = {
      id: "zig",
      label: "Zig",
      fileTypes: [".zig"],
      installed: false,
      relevantForWorkspace: false,
      linterOnly: false,
      installMethod: "manual"
    };
    render(
      <LanguageServersSettings
        mode="light"
        actions={{ list: vi.fn().mockResolvedValue([...servers, zig]), install: vi.fn() }}
      />
    );
    expect(await screen.findByText("TypeScript")).toBeDefined();
    expect(screen.queryByText("Zig")).toBeNull();
    fireEvent.click(screen.getByText("Show all 3"));
    expect(screen.getByText("Zig")).toBeDefined();
  });

  it("shows an empty state", async () => {
    render(
      <LanguageServersSettings
        mode="dark"
        actions={{ list: vi.fn().mockResolvedValue([]), install: vi.fn() }}
      />
    );
    expect(await screen.findByText("No language servers configured.")).toBeDefined();
  });
});
