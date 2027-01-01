// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ClaudePluginsPanel } from "./ClaudePluginsPanel.js";

const SOURCE = {
  url: "https://github.com/acme/kit",
  owner: "acme",
  repo: "kit",
  ref: "main",
  dir: "",
  commit: "abcdef1234"
};
const SEARCH = "Search plugins or paste a GitHub address";

function preview(extra: Record<string, unknown> = {}) {
  return {
    name: "kit",
    version: "2.0.0",
    digest: "d2",
    source: SOURCE,
    components: [
      { kind: "skill", name: "lint" },
      { kind: "hook", name: "1 hook command(s)" }
    ],
    hooks: [{ event: "SessionStart", command: "hooks/start.sh" }],
    warnings: [
      { code: "dangerous_pattern", message: "curl", subject: "hooks/start.sh" },
      { code: "dangerous_pattern", message: "rm", subject: "hooks/start.sh" }
    ],
    ...extra
  };
}

function runtime(answers: Record<string, unknown> = {}) {
  return vi.fn(async (method: string, _params?: unknown): Promise<unknown> => {
    if (method in answers) return answers[method];
    if (method === "listMokunPlugins") return { plugins: [], claudeCode: [] };
    if (method === "listClaudeMarketplaces") {
      return {
        marketplaces: [
          {
            name: "acme",
            origin: "mokun",
            repo: "acme/plugins",
            plugins: [
              { name: "kit", description: "Lints", url: SOURCE.url },
              { name: "elsewhere", description: "Not on GitHub" }
            ]
          }
        ]
      };
    }
    if (method === "checkMokunPluginUpdates") return { success: true, updates: [], failed: [] };
    return { success: true };
  });
}

describe("ClaudePluginsPanel", () => {
  it("opens a listed plugin and installs exactly what it showed", async () => {
    const call = runtime({ previewClaudePlugin: { success: true, preview: preview() } });
    render(<ClaudePluginsPanel mode="light" call={call} />);
    const request = { url: SOURCE.url, marketplace: "acme", plugin: "kit" };
    fireEvent.click(await screen.findByRole("button", { name: "View" }));
    const dialog = await screen.findByRole("dialog", { name: "kit" });
    expect(call).toHaveBeenCalledWith("previewClaudePlugin", request);
    expect(call).not.toHaveBeenCalledWith("installClaudePlugin", expect.anything());
    expect(within(dialog).getByText("When a chat starts")).toBeTruthy();
    expect(within(dialog).getByText("1 file contains commands worth a look")).toBeTruthy();

    const allow = within(dialog).getByRole("switch", { name: "Allow hooks" });
    expect(allow.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(allow);
    fireEvent.click(within(dialog).getByRole("button", { name: "Install" }));
    await waitFor(() =>
      expect(call).toHaveBeenCalledWith("installClaudePlugin", {
        ...request,
        expectedDigest: "d2",
        allowHooks: true
      })
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("shows a default marketplace as soon as it was fetched", async () => {
    const listed = [{ name: "late", origin: "mokun", plugins: [{ name: "kit", url: SOURCE.url }] }];
    let marketplaces: unknown[] = [];
    const base = runtime();
    const call = vi.fn(async (method: string): Promise<unknown> => {
      if (method === "listClaudeMarketplaces") return { marketplaces };
      if (method !== "checkMokunPluginUpdates") return base(method);
      marketplaces = listed;
      return { success: true, updates: [], failed: [], newMarketplaces: ["late"] };
    });
    render(<ClaudePluginsPanel mode="light" call={call} />);
    expect(await screen.findByRole("button", { name: "View" })).toBeTruthy();
    expect(screen.getByText(/Mokun has not checked them/)).toBeTruthy();
  });

  it("says which plugins only Claude Code can install", async () => {
    render(<ClaudePluginsPanel mode="light" call={runtime()} />);
    expect(await screen.findByText("Only in Claude Code")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "View" })).toHaveLength(1);
  });

  it("lists the plugins of a pasted address and can keep it as a marketplace", async () => {
    const url = "acme/tools";
    const call = runtime({
      previewClaudePlugin: {
        success: true,
        choice: { repo: url, url, marketplace: url, plugins: [{ name: "one" }, { name: "two" }] }
      },
      addClaudeMarketplace: { success: true, name: "tools" }
    });
    render(<ClaudePluginsPanel mode="light" call={call} />);
    await screen.findByText("Discover");
    const field = screen.getByLabelText(SEARCH);
    fireEvent.change(field, { target: { value: url } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(await screen.findByText("2 plugins at acme/tools")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep as marketplace" }));
    await waitFor(() => expect(call).toHaveBeenCalledWith("addClaudeMarketplace", { url }));
    expect(await screen.findByText("Discover")).toBeTruthy();
  });

  it("offers a newer version and keeps the allowed hooks while they are the same", async () => {
    const existing = {
      version: "1.0.0",
      sameSource: true,
      unchanged: false,
      hooksAllowed: true,
      changes: {
        added: [{ kind: "skill", name: "lint" }],
        changed: [],
        removed: [],
        hooksChanged: false
      }
    };
    const call = runtime({
      listMokunPlugins: {
        plugins: [{ name: "kit", version: "1.0.0", source: SOURCE, active: true, hasHooks: true }],
        claudeCode: [{ name: "commit", marketplace: "official", version: "1.1.0" }]
      },
      checkMokunPluginUpdates: {
        success: true,
        updates: [{ name: "kit", version: "2.0.0" }],
        failed: []
      },
      previewClaudePlugin: { success: true, preview: preview({ existing }) }
    });
    render(<ClaudePluginsPanel mode="light" call={call} />);
    expect(await screen.findByText("1.1.0 · installed in Claude Code")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Update to 2.0.0" }));
    const dialog = await screen.findByRole("dialog", { name: "Update kit to 2.0.0?" });
    expect(within(dialog).getByText("1.0.0 → 2.0.0 · acme/kit")).toBeTruthy();
    expect(within(dialog).getByText("Skills: lint")).toBeTruthy();
    expect(within(dialog).queryByText("Removed")).toBeNull();
    expect(within(dialog).getByRole("switch").getAttribute("aria-checked")).toBe("true");
  });

  it("offers the hooks that wait for the user on the plugin's row", async () => {
    const entry = { version: "1.0.0", source: SOURCE, active: true, hasHooks: true };
    const call = runtime({
      listMokunPlugins: {
        plugins: [
          { ...entry, name: "kit", hooksAllowed: false },
          { ...entry, name: "loom", hooksAllowed: true }
        ],
        claudeCode: []
      }
    });
    render(<ClaudePluginsPanel mode="light" call={call} />);
    fireEvent.click(await screen.findByRole("button", { name: "Allow hooks" }));
    await waitFor(() =>
      expect(call).toHaveBeenCalledWith("setMokunPluginHooks", { name: "kit", allowed: true })
    );
  });

  it("shows why a call failed where it was made", async () => {
    const call = runtime({ previewClaudePlugin: { success: false, error: "no such repository" } });
    render(<ClaudePluginsPanel mode="light" call={call} />);
    fireEvent.click(await screen.findByRole("button", { name: "View" }));
    expect((await screen.findByRole("alert")).textContent).toContain("no such repository");
  });
});
