// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { createRef } from "react";
import { createLeaveGuardRegistry } from "../application/leave-guard.js";
import type { EditorHandle } from "../features/editor/editor-adapter.js";
import type { EditorFileIO } from "../features/editor/editor-file-io.js";
import { EditorHost } from "./EditorHost.js";
import type { SessionActivityMap } from "../application/session-activity.js";
import { UnsavedQuitDialog } from "./UnsavedQuitDialog.js";
import type { UnsavedBridge } from "../infrastructure/tauri/tray-bridge.js";

const LAZY = { timeout: 10_000 };

const io: EditorFileIO = {
  readFile: async (path) => ({ ok: true as const, content: `text of ${path}\n`, modifiedAtMs: 1 }),
  writeFile: async () => ({ ok: true as const, modifiedAtMs: 2 })
};

const PROJECTS = [
  { name: "Alpha", workspaceRoot: "/a" },
  { name: "Beta", workspaceRoot: "/b" }
];

function setup(projects: typeof PROJECTS = PROJECTS) {
  const registry = createLeaveGuardRegistry();
  const handle = createRef<EditorHandle | null>() as React.MutableRefObject<EditorHandle | null>;
  const parked = { mode: "light", fileIO: io, platform: "linux" } as const;
  const ui = (root: string, openPath: string | null, nonce: number) => (
    <EditorHost
      root={root}
      leaveGuard={registry.guard}
      projects={projects}
      parked={parked}
      shown={{
        active: true,
        mode: "light",
        fileIO: io,
        platform: "linux",
        workspaceRoot: root,
        handleRef: handle,
        openRequest: openPath ? { path: openPath, pinned: true, nonce } : null
      }}
    />
  );
  const view = render(ui("/a", "a.ts", 1));
  return { registry, handle, show: (root: string) => view.rerender(ui(root, null, 1)), view, ui };
}

const shownText = (): string => document.querySelector(".cm-content")?.textContent ?? "";
const tabNames = (): string[] =>
  screen.queryAllByRole("tab").map((tab) => tab.getAttribute("aria-label") ?? "");

describe("EditorHost", () => {
  it("restores a dirty buffer when the person returns to its project, and names it for quit", async () => {
    const ed = setup();
    await waitFor(() => expect(shownText()).toContain("text of a.ts"), LAZY);
    act(() => ed.handle.current?.replaceContent("a.ts", "my unsaved edit\n"));
    await waitFor(() => expect(ed.registry.unsavedNames()).toEqual(["Alpha › a.ts"]));

    ed.show("/b");
    expect(ed.registry.unsavedNames()).toEqual(["Alpha › a.ts"]);
    expect(document.querySelector('[data-editor-root="/a"]')).not.toBeNull();
    expect(screen.queryAllByRole("tab")).toHaveLength(0);

    ed.show("/a");
    await waitFor(() => expect(tabNames()).toEqual(["a.ts (unsaved)"]));
    expect(shownText()).toContain("my unsaved edit");
    expect(ed.registry.unsavedNames()).toEqual(["Alpha › a.ts"]);
  });

  it("keeps a dirty parked editor whose root no project serves, named by its folder", async () => {
    const ed = setup();
    await waitFor(() => expect(shownText()).toContain("text of a.ts"), LAZY);
    act(() => ed.handle.current?.replaceContent("a.ts", "my unsaved edit\n"));
    await waitFor(() => expect(ed.registry.unsavedNames()).toEqual(["Alpha › a.ts"]));
    ed.show("/b");
    ed.view.rerender(ed.ui("/b", null, 1));
    expect(ed.registry.unsavedNames()).toEqual(["Alpha › a.ts"]);
    const without = (
      <EditorHost
        root="/b"
        leaveGuard={ed.registry.guard}
        projects={[PROJECTS[1]!]}
        parked={{ mode: "light", fileIO: io, platform: "linux" }}
        shown={{
          active: true,
          mode: "light",
          fileIO: io,
          platform: "linux",
          workspaceRoot: "/b",
          handleRef: ed.handle,
          openRequest: null
        }}
      />
    );
    ed.view.rerender(without);
    await waitFor(() => expect(ed.registry.unsavedNames()).toEqual(["a › a.ts"]));
    expect(document.querySelector('[data-editor-root="/a"]')).not.toBeNull();
  });

  it("lets a clean editor go with its project", async () => {
    const ed = setup();
    await waitFor(() => expect(shownText()).toContain("text of a.ts"), LAZY);
    ed.show("/b");
    await waitFor(() => expect(document.querySelector('[data-editor-root="/a"]')).toBeNull());
    expect(ed.registry.unsavedNames()).toEqual([]);
  });
});

function unsavedOf(registry: ReturnType<typeof createLeaveGuardRegistry>) {
  return {
    names: registry.unsavedNames,
    flushable: registry.flushable,
    flush: () => registry.flushPending()
  };
}

describe("UnsavedQuitDialog", () => {
  function bridge() {
    let ask: () => void = () => undefined;
    let agentsStop = false;
    let restart = false;
    const b: UnsavedBridge = {
      setUnsaved: vi.fn(async () => undefined),
      onQuitRequest: async (handler) => {
        ask = () => handler({ agentsStop, restart });
        return () => undefined;
      },
      quit: vi.fn(async () => undefined),
      cancelQuit: vi.fn(async () => undefined)
    };
    return {
      b,
      ask: () => ask(),
      agentsAlsoStop: () => (agentsStop = true),
      forRestart: () => (restart = true)
    };
  }

  it("asks about a restart for the update in its own words", async () => {
    const registry = createLeaveGuardRegistry();
    registry.guard.register(() => true, {
      scope: "workspace-editor",
      unsavedNames: () => ["a.ts"]
    });
    const { b, ask, forRestart } = bridge();
    render(<UnsavedQuitDialog mode="light" bridge={b} unsaved={unsavedOf(registry)} />);
    forRestart();
    await waitFor(() => expect(b.setUnsaved).toHaveBeenCalled());
    act(() => ask());
    await waitFor(() => expect(screen.getByText("Restart with unsaved changes?")).toBeDefined());
    expect(screen.getByText(/restarts to install the update.*a\.ts/)).toBeDefined();
    act(() => screen.getByRole("button", { name: "Restart" }).click());
    expect(b.quit).toHaveBeenCalledOnce();
  });

  const running = (generating: boolean): SessionActivityMap => ({
    "chat-1": {
      status: generating ? "running" : "idle",
      generating,
      phase: "idle",
      pendingPermission: false,
      pendingUserInput: false,
      error: null
    }
  });

  it("names what runs when no chat works: a server left in the background, a terminal", async () => {
    const { b, ask } = bridge();
    const probe = async () => [
      { kind: "command", name: "npm run dev" },
      { kind: "terminal", name: "vim" },
      { kind: "later", name: "x" }
    ];
    const unsaved = unsavedOf(createLeaveGuardRegistry());
    render(<UnsavedQuitDialog mode="light" bridge={b} unsaved={unsaved} probe={probe} />);
    await waitFor(() => expect(b.setUnsaved).toHaveBeenLastCalledWith(true));
    act(() => ask());
    await waitFor(() => expect(screen.getByText("Something is still running")).toBeDefined());
    const message = screen.getByText(/npm run dev/).textContent ?? "";
    expect(message.split("\n")).toHaveLength(3);
    act(() => screen.getByRole("button", { name: "Quit Mokun" }).click());
    expect(b.quit).toHaveBeenCalledOnce();
  });

  it("holds a quit while a chat works, and lets it through once the work is over", async () => {
    const unsaved = unsavedOf(createLeaveGuardRegistry());
    const { b, ask } = bridge();
    const dialog = (generating: boolean) => (
      <UnsavedQuitDialog mode="light" bridge={b} unsaved={unsaved} activity={running(generating)} />
    );
    const view = render(dialog(true));
    await waitFor(() => expect(b.setUnsaved).toHaveBeenLastCalledWith(true));
    act(() => ask());
    await waitFor(() => expect(screen.getByText("Mokun is still working")).toBeDefined());
    expect(screen.queryByText(/not saved/)).toBeNull();
    act(() => screen.getByRole("button", { name: "Cancel" }).click());
    expect(b.cancelQuit).toHaveBeenCalledOnce();
    expect(b.quit).not.toHaveBeenCalled();

    view.rerender(dialog(false));
    act(() => ask());
    await waitFor(() => expect(b.quit).toHaveBeenCalledOnce());
  });

  it("asks, listing the files that are unsaved by then, when a quit comes in", async () => {
    const registry = createLeaveGuardRegistry();
    let names: string[] = [];
    registry.guard.register(() => names.length > 0, {
      scope: "workspace-editor",
      unsavedNames: () => names
    });
    const { b, ask } = bridge();
    render(<UnsavedQuitDialog mode="light" bridge={b} unsaved={unsavedOf(registry)} />);
    await waitFor(() => expect(b.setUnsaved).toHaveBeenLastCalledWith(true));
    names = ["a.ts", "b.ts"];
    act(() => ask());
    await waitFor(() => expect(screen.getByText(/a\.ts, b\.ts/)).toBeDefined());
    act(() => screen.getByRole("button", { name: "Cancel" }).click());
    expect(b.cancelQuit).toHaveBeenCalledOnce();
    expect(b.quit).not.toHaveBeenCalled();
  });

  it("names the agents that stop in the same dialog when they apply too", async () => {
    const registry = createLeaveGuardRegistry();
    registry.guard.register(() => true, {
      scope: "workspace-editor",
      unsavedNames: () => ["Alpha › a.ts"]
    });
    const { b, ask, agentsAlsoStop } = bridge();
    render(<UnsavedQuitDialog mode="light" bridge={b} unsaved={unsavedOf(registry)} />);
    agentsAlsoStop();
    await waitFor(() => expect(b.setUnsaved).toHaveBeenCalled());
    act(() => ask());
    await waitFor(() => expect(screen.getByText(/Alpha › a\.ts/)).toBeDefined());
    expect(screen.getByText(/Scheduled automations stop/)).toBeDefined();
  });

  it("writes pending design drafts on a quit and quits without asking when nothing else is unsaved", async () => {
    const registry = createLeaveGuardRegistry();
    let drafts = true;
    const flush = vi.fn(async () => {
      drafts = false;
    });
    registry.guard.register(() => drafts, { scope: "design-edit", flush });
    const { b, ask } = bridge();
    render(<UnsavedQuitDialog mode="light" bridge={b} unsaved={unsavedOf(registry)} />);
    await waitFor(() => expect(b.setUnsaved).toHaveBeenLastCalledWith(true));
    act(() => ask());
    await waitFor(() => expect(b.quit).toHaveBeenCalledOnce());
    expect(flush).toHaveBeenCalledOnce();
    expect(screen.queryByRole("alertdialog", { hidden: true })).toBeNull();
  });

  it("writes the drafts and still asks about editor buffers", async () => {
    const registry = createLeaveGuardRegistry();
    const flush = vi.fn(async () => undefined);
    registry.guard.register(() => false, { scope: "design-edit", flush });
    registry.guard.register(() => true, {
      scope: "workspace-editor",
      unsavedNames: () => ["a.ts"]
    });
    const { b, ask } = bridge();
    render(<UnsavedQuitDialog mode="light" bridge={b} unsaved={unsavedOf(registry)} />);
    act(() => ask());
    await waitFor(() => expect(screen.getByText(/a\.ts/)).toBeDefined());
    expect(b.quit).not.toHaveBeenCalled();
  });

  it("asks when a draft write was refused and the drafts are still there", async () => {
    const registry = createLeaveGuardRegistry();
    registry.guard.register(() => true, { scope: "design-edit", flush: async () => false });
    const { b, ask } = bridge();
    render(<UnsavedQuitDialog mode="light" bridge={b} unsaved={unsavedOf(registry)} />);
    act(() => ask());
    await waitFor(() => expect(screen.getByRole("button", { name: "Cancel" })).toBeDefined());
    expect(b.quit).not.toHaveBeenCalled();
  });
});
