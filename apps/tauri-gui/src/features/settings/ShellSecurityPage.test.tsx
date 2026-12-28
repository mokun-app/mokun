// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { EMPTY_PERMISSION_RULES } from "../../domain/permission-rules.js";
import type { ShellSecurityLevel } from "../../domain/shell-security.js";
import { ShellSecurityPage, type ShellSecurityPageProps } from "./ShellSecurityPage.js";
import type { ShellSecurityPort } from "./shell-security-port.js";

function page(
  level: ShellSecurityLevel,
  record: Record<string, unknown> = {},
  props: Partial<ShellSecurityPageProps> = {}
) {
  let stored: Record<string, unknown> = { shellOsSandboxMode: "prefer", ...record };
  const port = {
    settings: {
      load: vi.fn(async () => stored),
      save: vi.fn(async (next: Record<string, unknown>) => {
        stored = next;
      })
    },
    sandbox: { load: vi.fn().mockResolvedValue(null), setUp: vi.fn() },
    loadOverrides: vi
      .fn()
      .mockResolvedValue([
        { name: "Lantern", workspaceRoot: "/work/lantern", summary: "Sandbox off" }
      ]),
    grants: {
      load: vi.fn().mockResolvedValue({ grants: [], everywhere: 0 }),
      revoke: vi.fn(),
      allowCommands: vi.fn()
    },
    rules: { load: vi.fn().mockResolvedValue(EMPTY_PERMISSION_RULES), edit: vi.fn() },
    hooks: {
      load: vi.fn().mockResolvedValue({ path: "/work/hooks.json", json: "{}" }),
      save: vi.fn(),
      trustImported: vi.fn(),
      loadSkillApprovals: vi.fn().mockResolvedValue([]),
      revokeSkillApproval: vi.fn()
    }
  } satisfies ShellSecurityPort;
  render(
    <ShellSecurityPage
      mode="light"
      level={level}
      port={port}
      platform="linux"
      homeDir="/home/dev"
      sandboxRequired={false}
      version={0}
      onOpenAppSettings={vi.fn()}
      {...props}
    />
  );
  return port;
}

const internet = (): Promise<HTMLElement> =>
  screen.findByRole("switch", { name: "Internet access" });
const isDisabled = (element: HTMLElement): boolean => (element as HTMLButtonElement).disabled;

describe("ShellSecurityPage", () => {
  it("writes a changed switch key by key", async () => {
    const port = page("app");
    fireEvent.click(await internet());
    await waitFor(() =>
      expect(port.settings.save).toHaveBeenCalledWith(expect.anything(), {
        shellSandboxFullNetwork: true
      })
    );
    expect((await internet()).getAttribute("aria-checked")).toBe("true");
  });

  it("names the projects that differ, on the app's page only", async () => {
    page("app");
    fireEvent.click(await screen.findByRole("button", { name: /Projects/ }));
    expect(screen.getByText("Lantern")).toBeTruthy();
    expect(screen.queryByText("Hooks")).toBeNull();
  });

  it("marks a project's own switch and gives it back", async () => {
    const followApp = vi.fn().mockResolvedValue(undefined);
    const port = page(
      "code",
      { shellSandboxFullNetwork: true },
      { own: { keys: new Set(["shellSandboxFullNetwork"]), followApp } }
    );
    expect(await screen.findByText("Only in this project")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Use the app setting" }));
    await waitFor(() => expect(followApp).toHaveBeenCalledWith("shellSandboxFullNetwork"));
    expect(port.loadOverrides).not.toHaveBeenCalled();
    expect(await screen.findByText("Hooks")).toBeTruthy();
  });

  it("shows a chat project the app's values without letting it change them", async () => {
    const port = page("chat", { shellSandboxFullNetwork: true });
    expect(isDisabled(await internet())).toBe(true);
    expect(isDisabled(screen.getByRole("button", { name: /^Sandbox/ }))).toBe(true);
    expect(screen.queryByText("Permission rules")).toBeNull();
    expect(port.rules.load).not.toHaveBeenCalled();
    expect(await screen.findByText("Always allowed")).toBeTruthy();
  });

  it("locks what only a sandbox can hold back while there is none", async () => {
    page("code", { shellOsSandboxMode: "off" });
    expect(isDisabled(await internet())).toBe(true);
    expect(isDisabled(screen.getByRole("button", { name: /^Project files/ }))).toBe(true);
  });

  it("warns under the switch that runs every command", async () => {
    page("app", { shellAutoApprove: true });
    const toggle = await screen.findByRole("switch", { name: "Run every command without asking" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(screen.getAllByRole("status").length).toBeGreaterThan(0);
  });

  it("offers local servers on macOS and Docker everywhere but on Windows", async () => {
    const offered = async (platform: "macos" | "linux" | "windows"): Promise<boolean[]> => {
      page("code", {}, { platform });
      await internet();
      const has = ["Docker", "Local servers"].map(
        (name) => screen.queryByRole("switch", { name }) !== null
      );
      cleanup();
      return has;
    };
    expect(await offered("macos")).toEqual([true, true]);
    expect(await offered("linux")).toEqual([true, false]);
    expect(await offered("windows")).toEqual([false, false]);
  });
});
