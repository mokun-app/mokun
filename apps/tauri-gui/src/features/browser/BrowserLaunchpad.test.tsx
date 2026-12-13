// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BrowserLaunchpadView } from "../../domain/browser-launchpad.js";
import { BrowserLaunchpad } from "./BrowserLaunchpad.js";

afterEach(cleanup);

const full: BrowserLaunchpadView = {
  servers: [
    {
      url: "http://localhost:5173/",
      port: 5173,
      taskId: "t1",
      command: "vite",
      startedAt: 8 * 60_000,
      scriptName: "web"
    }
  ],
  scripts: [
    { name: "docs", command: "npm run docs", script: "astro dev", port: 4321 },
    { name: "lint", command: "npm run lint", script: "eslint .", taskId: "t2" }
  ],
  recent: [
    {
      url: "http://localhost:3000/pricing",
      title: "Pricing",
      at: 3,
      favicon: "data:image/png;base64,AAAA"
    }
  ]
};

function show(
  launchpad: BrowserLaunchpadView | null,
  extra: { starting?: string[]; error?: string } = {}
) {
  const onOpen = vi.fn();
  const onStart = vi.fn();
  const onFocusAddress = vi.fn();
  render(
    <BrowserLaunchpad
      mode="light"
      launchpad={launchpad}
      starting={new Set(extra.starting ?? [])}
      error={extra.error ?? null}
      platform="macos"
      onOpen={onOpen}
      onStart={onStart}
      onFocusAddress={onFocusAddress}
      now={10 * 60_000}
    />
  );
  return { onOpen, onStart, onFocusAddress };
}

describe("BrowserLaunchpad", () => {
  it("opens a running server and a recent page", () => {
    const { onOpen } = show(full);
    fireEvent.click(screen.getByRole("button", { name: "Open localhost:5173" }));
    expect(onOpen).toHaveBeenLastCalledWith("http://localhost:5173/");
    fireEvent.click(screen.getByRole("button", { name: /localhost:3000\/pricing/ }));
    expect(onOpen).toHaveBeenLastCalledWith("http://localhost:3000/pricing");
  });

  it("starts a script, and disables one that already runs or is starting", () => {
    const { onStart } = show(full, { starting: ["docs"] });
    expect(
      (screen.getByRole("button", { name: "Starting docs…" }) as HTMLButtonElement).disabled
    ).toBe(true);
    expect(screen.queryByRole("button", { name: "Start lint" })).toBeNull();
    expect(screen.getByText("Running")).toBeTruthy();
    expect(onStart).not.toHaveBeenCalled();
  });

  it("calls onStart for a startable script", () => {
    const { onStart } = show(full);
    fireEvent.click(screen.getByRole("button", { name: "Start docs" }));
    expect(onStart).toHaveBeenCalledWith(full.scripts[0]);
  });

  it("shows a failed start inline", () => {
    show(full, { error: "No such script" });
    expect(screen.getByRole("alert").textContent).toContain("No such script");
  });

  it("hides empty sections and lists only the shortcuts the pane has", () => {
    show({ servers: [], scripts: [], recent: full.recent });
    expect(screen.queryByText("Running in this chat")).toBeNull();
    expect(screen.queryByText("Start from the project")).toBeNull();
    expect(screen.getByText("Recent in this project")).toBeTruthy();
    expect(screen.getAllByText("⌘L")).toHaveLength(2);
    expect(screen.getByText("⌘R")).toBeTruthy();
    expect(screen.getByText("⌘F")).toBeTruthy();
  });

  it("shows the server's age and the page's favicon", () => {
    show(full);
    expect(screen.getByText(/2 minutes ago/)).toBeTruthy();
    const icon = document.querySelector('img[src="data:image/png;base64,AAAA"]');
    expect(icon).not.toBeNull();
  });

  it("focuses the address field from the hero", () => {
    const { onFocusAddress } = show(full);
    fireEvent.click(screen.getByRole("button", { name: /Address, search or server name/ }));
    expect(onFocusAddress).toHaveBeenCalled();
  });

  it("stands as the hero alone when there is nothing to offer", () => {
    show({ servers: [], scripts: [], recent: [] });
    expect(screen.getByText("New page")).toBeTruthy();
    expect(screen.queryByText("Recent in this project")).toBeNull();
    cleanup();
    show(null);
    expect(screen.getByText("New page")).toBeTruthy();
  });
});
