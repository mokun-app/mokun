// @vitest-environment jsdom
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { JSX } from "react";
import { describe, expect, it, vi } from "vitest";

import { INITIAL_APP_SHELL, type AppShellState } from "../application/app-shell-store.js";
import type { DesignHandoffOutcome } from "../infrastructure/tauri/design-bridge.js";
import { useDesignHandoff, type DesignHandoffPort } from "./use-design-handoff.js";

const RECENTS = [
  { id: "r-old", name: "old-app", displayPath: "/home/me/old-app", lastOpened: 1 },
  { id: "r-open", name: "shop", displayPath: "/home/me/shop", lastOpened: 2 },
  { id: "r-new", name: "site", displayPath: "/home/me/site", lastOpened: 3 },
  { id: "r-chat", name: "Chat Workspace", displayPath: "/data/mokun/Chat Workspace", lastOpened: 4 }
];

const success = (recentId: string, name: string): DesignHandoffOutcome => ({
  success: true,
  prompt: "Build the design in .mokun/design-handoff/landing/",
  workspace: { recentId, name, root: `/home/me/${name}` }
});

function port(overrides: Partial<DesignHandoffPort> = {}): DesignHandoffPort {
  return {
    list: vi.fn(async () => ({ recents: RECENTS, homeDir: "/home/me" })),
    pickFolder: vi.fn(async () => ({ grantId: "g1", name: "fresh" })),
    prepare: vi.fn(async () => success("r-new", "site")),
    ...overrides
  };
}

function harness(
  handoffPort: DesignHandoffPort,
  open = vi.fn(),
  projectId: string | null = "p1"
): {
  shell: () => AppShellState;
  open: typeof open;
  Host: () => JSX.Element;
  start: () => void;
} {
  let shell: AppShellState = { ...INITIAL_APP_SHELL, surface: "chat", designTab: true };
  const setShell = vi.fn((next: AppShellState | ((prev: AppShellState) => AppShellState)) => {
    shell = typeof next === "function" ? next(shell) : next;
  });
  let start: (() => void) | null = null;
  function Host(): JSX.Element {
    const handoff = useDesignHandoff({
      theme: "light",
      projectId,
      connectionId: "c1",
      setShell: setShell as never,
      chatProjectRoots: ["/data/mokun/Chat Workspace"],
      port: handoffPort,
      workspace: { currentLeaseId: "r-open", open }
    });
    start = handoff.toCode;
    return <>{handoff.dialog}</>;
  }
  return { shell: () => shell, open, Host, start: () => act(() => start?.()) };
}

describe("useDesignHandoff", () => {
  it("lists the code projects, the open one first, without Mokun's own folders", async () => {
    const h = harness(port());
    render(<h.Host />);
    h.start();
    await screen.findByRole("menuitem", { name: /shop/ });
    const rows = screen.getAllByRole("menuitem");
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining("shop"),
      expect.stringContaining("site"),
      expect.stringContaining("old-app"),
      expect.stringContaining("Choose folder…")
    ]);
    expect(rows[0]?.textContent).toContain("Open now · ~/shop");
    expect(screen.queryByText("Chat Workspace")).toBeNull();
  });

  it("focuses the first row and walks the rows with the arrow keys", async () => {
    const h = harness(port());
    render(<h.Host />);
    h.start();
    const first = await screen.findByRole("menuitem", { name: /shop/ });
    await waitFor(() => expect(document.activeElement).toBe(first));
    fireEvent.keyDown(first, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: /site/ }));
    fireEvent.keyDown(document.activeElement as Element, { key: "ArrowUp" });
    expect(document.activeElement).toBe(first);
  });

  it("hands off into the chosen recent and opens the Code tab on it with the prompt", async () => {
    const handoffPort = port();
    const h = harness(handoffPort);
    render(<h.Host />);
    h.start();
    (await screen.findByRole("menuitem", { name: /site/ })).click();
    await waitFor(() => expect(h.shell().surface).toBe("code"));
    expect(handoffPort.prepare).toHaveBeenCalledWith("c1", "p1", { recentId: "r-new" });
    expect(h.shell()).toMatchObject({
      designTab: false,
      composerSeed: { text: "Build the design in .mokun/design-handoff/landing/", nonce: 1 }
    });
    expect(h.open).toHaveBeenCalledWith("/home/me/site", "site", "r-new");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the open code project without reopening it", async () => {
    const h = harness(port({ prepare: vi.fn(async () => success("r-open", "shop")) }));
    render(<h.Host />);
    h.start();
    (await screen.findByRole("menuitem", { name: /shop/ })).click();
    await waitFor(() => expect(h.shell().surface).toBe("code"));
    expect(h.open).not.toHaveBeenCalled();
  });

  it("hands off into a folder picked in the native dialog", async () => {
    const handoffPort = port({ prepare: vi.fn(async () => success("r-fresh", "fresh")) });
    const h = harness(handoffPort);
    render(<h.Host />);
    h.start();
    (await screen.findByRole("menuitem", { name: /Choose folder/ })).click();
    await waitFor(() => expect(h.open).toHaveBeenCalledWith("/home/me/fresh", "fresh", "r-fresh"));
    expect(handoffPort.prepare).toHaveBeenCalledWith("c1", "p1", { grantId: "g1" });
  });

  it("shows a refusal inline and stays open", async () => {
    const h = harness(
      port({
        prepare: vi.fn(
          async (): Promise<DesignHandoffOutcome> => ({
            success: false,
            error: "This design has no pages yet."
          })
        )
      })
    );
    render(<h.Host />);
    h.start();
    (await screen.findByRole("menuitem", { name: /site/ })).click();
    expect((await screen.findByRole("alert")).textContent).toContain(
      "This design has no pages yet."
    );
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(h.shell().surface).toBe("chat");
  });

  it("says when the recents could not be listed instead of claiming there are none", async () => {
    const h = harness(
      port({
        list: vi.fn(async () => {
          throw new Error("the recent list is unreadable");
        })
      })
    );
    render(<h.Host />);
    h.start();
    expect((await screen.findByRole("alert")).textContent).toContain(
      "The recent code projects could not be read: the recent list is unreadable"
    );
    expect(screen.queryByText(/recent code projects yet|No recent/i)).toBeNull();
    expect(screen.getByRole("menuitem", { name: /Choose folder/ })).toBeTruthy();
  });

  it("words a refusal Rust made, and keeps the runtime's own text for its refusals", async () => {
    const prepare = vi
      .fn()
      .mockResolvedValueOnce({ success: false, error: "", code: "code_folder_reserved" })
      .mockResolvedValueOnce({ success: false, error: "Keine Seiten.", code: "no_pages" });
    const h = harness(port({ prepare }));
    render(<h.Host />);
    h.start();
    (await screen.findByRole("menuitem", { name: /site/ })).click();
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Mokun’s own data folder is not a code project. Choose another folder."
    );
    (await screen.findByRole("menuitem", { name: /site/ })).click();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Keine Seiten."));
  });

  it("offers nothing without an open project or a desktop bridge", () => {
    const base = {
      theme: "light" as const,
      connectionId: "c1",
      setShell: vi.fn(),
      chatProjectRoots: []
    };
    expect(
      renderHook(() => useDesignHandoff({ ...base, projectId: null, port: port() })).result.current
        .toCode
    ).toBeNull();
    expect(
      renderHook(() => useDesignHandoff({ ...base, projectId: "p1" })).result.current.toCode
    ).toBeNull();
  });

  it("with a chat half, a named design has both entries: the chat dialog and the app picker", async () => {
    const handoffPort = port();
    let entries: Pick<ReturnType<typeof useDesignHandoff>, "toChatFor" | "toCodeFor"> | null = null;
    const chat = {
      projects: [
        { id: "d9", name: "Landing", workspaceRoot: "/data/d9", design: { outputType: "auto" } },
        { id: "c1", name: "Campaign", workspaceRoot: "/data/c1" }
      ],
      activeProjectRoot: null,
      handOff: vi.fn(),
      open: vi.fn()
    };
    function Host(): JSX.Element {
      const handoff = useDesignHandoff({
        theme: "light",
        projectId: null,
        connectionId: "c1",
        setShell: vi.fn() as never,
        chatProjectRoots: [],
        port: handoffPort,
        workspace: { currentLeaseId: "r-open", open: vi.fn(), chat }
      });
      entries = handoff;
      return <>{handoff.dialog}</>;
    }
    render(<Host />);
    act(() => entries?.toChatFor?.("d9"));
    expect(screen.getByRole("dialog", { name: "Add “Landing” to a chat project" })).toBeTruthy();
    expect(handoffPort.list).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    act(() => entries?.toCodeFor?.("d9"));
    expect(screen.getByRole("dialog", { name: "Have it built as an app" })).toBeTruthy();
    (await screen.findByRole("menuitem", { name: /site/ })).click();
    await waitFor(() =>
      expect(handoffPort.prepare).toHaveBeenCalledWith("c1", "d9", { recentId: "r-new" })
    );
  });

  it("offers the chat entry only with a chat half and the app entry only with the native half", () => {
    const base = {
      theme: "light" as const,
      connectionId: "c1",
      setShell: vi.fn(),
      chatProjectRoots: []
    };
    const codeOnly = renderHook(() => useDesignHandoff({ ...base, projectId: null, port: port() }))
      .result.current;
    expect(codeOnly.toChatFor).toBeNull();
    expect(typeof codeOnly.toCodeFor).toBe("function");
    const chatOnly = renderHook(() =>
      useDesignHandoff({
        ...base,
        projectId: null,
        workspace: {
          chat: { projects: [], activeProjectRoot: null, handOff: vi.fn(), open: vi.fn() }
        }
      })
    ).result.current;
    expect(chatOnly.toCodeFor).toBeNull();
    expect(typeof chatOnly.toChatFor).toBe("function");
  });
});
