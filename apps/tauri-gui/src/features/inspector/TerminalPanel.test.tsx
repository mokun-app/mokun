// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TerminalPanel } from "./TerminalPanel.js";
import { TerminalTabStore } from "./terminal-store.js";
import type { TerminalTaskApi } from "./terminal-shell.js";
import { setUiPlatform } from "../../ui/ui-platform.js";

interface FakeTerminal {
  cols: number;
  rows: number;
  options: Record<string, unknown>;
  written: string[];
  disposed: boolean;
  selection: string;
  select(text: string): void;
  buffer: { active: { viewportY: number } };
  pasted: string[];
  keyHandler: ((event: KeyboardEvent) => boolean) | null;
  type(data: string): void;
  press(data: string): void;
  resize(cols: number, rows: number): void;
}

const fake = vi.hoisted(() => ({ terminals: [] as unknown[] }));

vi.mock("@xterm/xterm", () => ({
  Terminal: class {
    cols = 80;
    rows = 24;
    options: Record<string, unknown> = {};
    written: string[] = [];
    disposed = false;
    selection = "";
    pasted: string[] = [];
    keyHandler: ((event: KeyboardEvent) => boolean) | null = null;
    private data: Array<(data: string) => void> = [];
    private keys: Array<() => void> = [];
    private sizes: Array<(size: { cols: number; rows: number }) => void> = [];
    constructor() {
      fake.terminals.push(this);
    }
    loadAddon(): void {}
    open(): void {}
    focus(): void {}
    attachCustomKeyEventHandler(handler: (event: KeyboardEvent) => boolean): void {
      this.keyHandler = handler;
    }
    hasSelection(): boolean {
      return this.selection.length > 0;
    }
    getSelection(): string {
      return this.selection;
    }
    buffer = { active: { viewportY: 0 } };
    private selections: Array<() => void> = [];
    getSelectionPosition() {
      return this.selection ? { start: { x: 0, y: 2 }, end: { x: 8, y: 4 } } : undefined;
    }
    onSelectionChange(handler: () => void) {
      this.selections.push(handler);
      return { dispose: () => undefined };
    }
    onRender() {
      return { dispose: () => undefined };
    }
    select(text: string): void {
      this.selection = text;
      this.selections.forEach((handler) => handler());
    }
    clearSelection(): void {
      this.select("");
    }
    paste(text: string): void {
      this.pasted.push(text);
    }
    write(text: string): void {
      this.written.push(text);
    }
    onData(handler: (data: string) => void) {
      this.data.push(handler);
      return { dispose: () => undefined };
    }
    onKey(handler: () => void) {
      this.keys.push(handler);
      return { dispose: () => undefined };
    }
    onResize(handler: (size: { cols: number; rows: number }) => void) {
      this.sizes.push(handler);
      return { dispose: () => undefined };
    }
    dispose(): void {
      this.disposed = true;
    }
    type(data: string): void {
      this.data.forEach((handler) => handler(data));
    }
    /** A keyboard key: xterm names the key before it hands on the bytes. */
    press(data: string): void {
      this.keys.forEach((handler) => handler());
      this.type(data);
    }
    resize(cols: number, rows: number): void {
      this.cols = cols;
      this.rows = rows;
      this.sizes.forEach((handler) => handler({ cols, rows }));
    }
  }
}));
vi.mock("@xterm/addon-fit", () => ({
  FitAddon: class {
    fit(): void {}
  }
}));
vi.mock("@xterm/xterm/css/xterm.css", () => ({}));

const terminals = (): FakeTerminal[] => fake.terminals as FakeTerminal[];

/** A runtime whose shells print and exit when the test says so. */
function shellApi() {
  const pending = new Map<string, Array<(read: ReadResult) => void>>();
  const queued = new Map<string, ReadResult[]>();
  let counter = 0;
  type ReadResult = Awaited<ReturnType<TerminalTaskApi["read"]>>;
  const api = {
    start: vi.fn(async (_size: { cols: number; rows: number }) => ({
      taskId: `shell_${(counter += 1)}`
    })),
    read: vi.fn(
      (taskId: string, _offset: number, _waitMs: number) =>
        new Promise<ReadResult>((resolve) => {
          const ready = queued.get(taskId)?.shift();
          if (ready) resolve(ready);
          else pending.set(taskId, [...(pending.get(taskId) ?? []), resolve]);
        })
    ),
    write: vi.fn(async (_taskId: string, _input: string, _typed?: boolean) => true),
    resize: vi.fn(async (_taskId: string, _cols: number, _rows: number) => undefined),
    kill: vi.fn(async (_taskId: string) => undefined)
  };
  const emit = (taskId: string, read: Partial<ReadResult>): void => {
    const full: ReadResult = { status: "running", output: "", exitCode: null, ...read };
    const waiter = pending.get(taskId)?.shift();
    if (waiter) waiter(full);
    else queued.set(taskId, [...(queued.get(taskId) ?? []), full]);
  };
  return { api: api satisfies TerminalTaskApi, emit };
}

type ShellApi = ReturnType<typeof shellApi>["api"];

/** Every folder's lane is the same fake runtime unless `lanes` names another. */
function storeOver(api: ShellApi, lanes: Record<string, ShellApi> = {}): TerminalTabStore {
  return new TerminalTabStore((root) => {
    const own = lanes[root] ?? api;
    let pinned = false;
    return {
      ...own,
      start: async (size) => {
        const started = await own.start(size);
        pinned = true;
        return started;
      },
      pinned: () => pinned
    };
  });
}

const ORCHARD = "/work/orchard";

function Drawer(props: {
  store: TerminalTabStore;
  project?: string | null;
  visible?: boolean;
  mode?: "light" | "dark";
  onClose?: () => void;
  onAddToChat?: (file: File) => void;
}) {
  return (
    <TerminalPanel
      mode={props.mode ?? "light"}
      store={props.store}
      project={props.project === undefined ? ORCHARD : props.project}
      visible={props.visible ?? true}
      onAddToChat={props.onAddToChat}
      {...(props.onClose ? { onClose: props.onClose } : {})}
    />
  );
}

describe("TerminalPanel", () => {
  beforeEach(() => {
    fake.terminals.length = 0;
  });

  it("opens one login shell with the terminal's size and renders its raw output", async () => {
    const { api, emit } = shellApi();
    render(<Drawer store={storeOver(api)} />);
    await waitFor(() => expect(api.start).toHaveBeenCalledWith({ cols: 80, rows: 24 }));
    expect(screen.getByText("orchard 1")).toBeDefined();
    expect(screen.queryByLabelText("Shell command")).toBeNull();

    const term = terminals()[0]!;
    emit("shell_1", { output: "\u001b[32mhello\u001b[0m\r\n", nextOffset: 14 });
    await waitFor(() => expect(term.written).toContain("\u001b[32mhello\u001b[0m\r\n"));
    // The next read continues from the runtime's offset and waits for output.
    await waitFor(() => expect(api.read).toHaveBeenCalledTimes(2));
    expect(api.read).toHaveBeenLastCalledWith("shell_1", 14, expect.any(Number));
    expect(vi.mocked(api.read).mock.calls[0]?.[2]).toBeGreaterThan(0);
  });

  describe("on Windows", () => {
    const clipboard = { writeText: vi.fn(async () => undefined), readText: vi.fn(async () => "") };

    beforeEach(() => {
      setUiPlatform("windows");
      Object.defineProperty(navigator, "clipboard", { value: clipboard, configurable: true });
      clipboard.writeText.mockClear();
    });
    afterEach(() => {
      setUiPlatform("macos");
      vi.restoreAllMocks();
    });

    const chord = (key: string, mods: Partial<KeyboardEvent> = {}): KeyboardEvent =>
      new KeyboardEvent("keydown", { key, cancelable: true, ...mods });

    it("copies a selection with Ctrl+C, and sends ^C to the shell without one", async () => {
      const { api } = shellApi();
      render(<Drawer store={storeOver(api)} />);
      await waitFor(() => expect(api.start).toHaveBeenCalled());
      const term = terminals()[0]!;
      expect(term.keyHandler?.(chord("c", { ctrlKey: true }))).toBe(true);
      term.selection = "npm test";
      expect(term.keyHandler?.(chord("c", { ctrlKey: true }))).toBe(false);
      expect(clipboard.writeText).toHaveBeenCalledWith("npm test");
      await waitFor(() => expect(term.selection).toBe(""));
    });

    it("pastes the clipboard with Ctrl+V and on a right click without a selection", async () => {
      clipboard.readText.mockResolvedValue("ls -la");
      const { api } = shellApi();
      render(<Drawer store={storeOver(api)} />);
      await waitFor(() => expect(api.start).toHaveBeenCalled());
      const term = terminals()[0]!;
      expect(term.keyHandler?.(chord("v", { ctrlKey: true }))).toBe(false);
      await waitFor(() => expect(term.pasted).toEqual(["ls -la"]));
      const screenElement = screen.getByLabelText("Terminal output").firstElementChild!;
      screenElement.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true })
      );
      await waitFor(() => expect(term.pasted).toEqual(["ls -la", "ls -la"]));
    });
  });

  it("hands selected text to the chat, from its button and from a right click", async () => {
    const { api } = shellApi();
    const added: File[] = [];
    render(<Drawer store={storeOver(api)} onAddToChat={(file) => added.push(file)} />);
    await waitFor(() => expect(api.start).toHaveBeenCalled());
    const term = terminals()[0]!;
    expect(screen.queryByRole("button", { name: "Add to chat" })).toBeNull();
    act(() => term.select("  \n"));
    expect(screen.queryByRole("button", { name: "Add to chat" })).toBeNull();

    act(() => term.select("$ npm test\nFAIL a\n1 failed\n"));
    fireEvent.click(screen.getByRole("button", { name: "Add to chat" }));
    expect(added.map((file) => file.name)).toEqual(["Terminal, 3 lines"]);
    expect(await added[0]!.text()).toBe("$ npm test\nFAIL a\n1 failed");
    expect(screen.queryByRole("button", { name: "Add to chat" })).toBeNull();

    act(() => term.select("ok"));
    fireEvent.contextMenu(screen.getByLabelText("Terminal output").firstElementChild!);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Add to chat" }));
    expect(added.map((file) => file.name)).toEqual(["Terminal, 3 lines", "Terminal, 1 line"]);
    expect(api.write).not.toHaveBeenCalled();
  });

  it("sends keystrokes raw and in order, without adding a newline", async () => {
    const { api } = shellApi();
    const gate: Array<(ok: boolean) => void> = [];
    api.write.mockImplementation(
      (_id: string, _input: string) => new Promise<boolean>((resolve) => gate.push(resolve))
    );
    render(<Drawer store={storeOver(api)} mode="dark" />);
    await waitFor(() => expect(api.read).toHaveBeenCalled());
    const term = terminals()[0]!;
    term.type("l");
    term.type("s");
    term.type("\u001b[A");
    await waitFor(() => expect(api.write).toHaveBeenCalledTimes(1));
    expect(api.write).toHaveBeenLastCalledWith("shell_1", "l", false);
    gate[0]?.(true);
    // What was typed while the first write was in flight goes out as one ordered chunk.
    await waitFor(() => expect(api.write).toHaveBeenCalledTimes(2));
    expect(api.write).toHaveBeenLastCalledWith("shell_1", "s\u001b[A", false);
  });

  it("resizes the shell with the terminal", async () => {
    const { api } = shellApi();
    render(<Drawer store={storeOver(api)} />);
    await waitFor(() => expect(api.read).toHaveBeenCalled());
    act(() => terminals()[0]!.resize(132, 40));
    expect(api.resize).toHaveBeenCalledWith("shell_1", 132, 40);
  });

  it("keeps hidden tabs streaming and kills a closed tab's shell", async () => {
    const { api, emit } = shellApi();
    render(<Drawer store={storeOver(api)} />);
    await waitFor(() => expect(api.start).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByLabelText("New terminal tab"));
    await waitFor(() => expect(api.start).toHaveBeenCalledTimes(2));

    // Tab 1 is hidden now but still receives output.
    emit("shell_1", { output: "background build done\r\n" });
    await waitFor(() => expect(terminals()[0]!.written.join("")).toContain("background build"));
    expect(api.kill).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByLabelText(/^Close/)[0]!);
    await waitFor(() => expect(api.kill).toHaveBeenCalledWith("shell_1"));
    expect(terminals()[0]!.disposed).toBe(true);
    expect(api.kill).not.toHaveBeenCalledWith("shell_2");
  });

  it("says when the shell exited and starts a new one on request", async () => {
    const { api, emit } = shellApi();
    render(<Drawer store={storeOver(api)} />);
    await waitFor(() => expect(api.read).toHaveBeenCalled());
    emit("shell_1", { status: "completed", output: "logout\r\n", exitCode: 3 });
    await waitFor(() =>
      expect(terminals()[0]!.written.join("")).toContain("Shell exited with code 3")
    );
    fireEvent.click(await screen.findByRole("button", { name: "New shell" }));
    await waitFor(() => expect(api.start).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("button", { name: "New shell" })).toBeNull();
    // The old shell is already gone; only the new one is read.
    await waitFor(() =>
      expect(api.read).toHaveBeenLastCalledWith("shell_2", 0, expect.any(Number))
    );
  });

  it("reports a shell that could not start and offers a new one", async () => {
    const { api } = shellApi();
    api.start.mockRejectedValueOnce(new Error("pty missing"));
    render(<Drawer store={storeOver(api)} />);
    await waitFor(() =>
      expect(terminals()[0]!.written.join("")).toContain("Could not start the shell: pty missing")
    );
    expect(await screen.findByRole("button", { name: "New shell" })).toBeDefined();
  });

  it("opens no tab until a project is served, and none while the drawer is closed", async () => {
    const { api } = shellApi();
    const store = storeOver(api);
    const view = render(<Drawer store={store} project={null} />);
    expect((screen.getByLabelText("New terminal tab") as HTMLButtonElement).disabled).toBe(true);
    view.rerender(<Drawer store={store} visible={false} />);
    await act(async () => undefined);
    expect(api.start).not.toHaveBeenCalled();
    view.rerender(<Drawer store={store} />);
    await waitFor(() => expect(api.start).toHaveBeenCalledTimes(1));
  });

  it("keeps every tab and shell across a project switch and when the panel goes away", async () => {
    const orchard = shellApi();
    const ledger = shellApi();
    const store = storeOver(orchard.api, { "/work/ledger": ledger.api });
    const view = render(<Drawer store={store} />);
    await waitFor(() => expect(orchard.api.read).toHaveBeenCalled());
    view.rerender(<Drawer store={store} project="/work/ledger" />);
    await waitFor(() => expect(ledger.api.read).toHaveBeenCalled());
    expect(screen.getByText("orchard 1")).toBeDefined();
    expect(screen.getByText("ledger 2")).toBeDefined();
    view.unmount();
    expect(orchard.api.kill).not.toHaveBeenCalled();

    // Drawn again, the same screens come back and no second shell starts.
    render(<Drawer store={store} project="/work/ledger" />);
    await act(async () => undefined);
    expect(orchard.api.start).toHaveBeenCalledTimes(1);
    expect(terminals()).toHaveLength(2);
  });

  it("holds a project only for a shell the user typed or pasted into", async () => {
    const orchard = shellApi();
    const store = storeOver(orchard.api);
    render(<Drawer store={store} />);
    await waitFor(() => expect(orchard.api.read).toHaveBeenCalled());
    // The terminal's own answer to the shell goes out, but nobody typed it.
    act(() => terminals()[0]!.type("\u001b[24;80R"));
    await waitFor(() =>
      expect(orchard.api.write).toHaveBeenLastCalledWith("shell_1", "\u001b[24;80R", false)
    );
    expect(store.heldRoots()).toEqual([]);

    act(() => terminals()[0]!.press("l"));
    expect(store.heldRoots()).toEqual([ORCHARD]);
    await waitFor(() => expect(orchard.api.write).toHaveBeenLastCalledWith("shell_1", "l", true));

    fireEvent.click(screen.getByLabelText("New terminal tab"));
    await waitFor(() => expect(orchard.api.start).toHaveBeenCalledTimes(2));
    act(() => store.close("terminal-1"));
    expect(store.heldRoots()).toEqual([]);
    const screenElement = screen.getByLabelText("Terminal output").firstElementChild!;
    act(() => void screenElement.dispatchEvent(new Event("paste", { bubbles: true })));
    expect(store.heldRoots()).toEqual([ORCHARD]);
  });

  it("removes an untouched tab quietly when the runtime ends its shell", async () => {
    const { api, emit } = shellApi();
    const store = storeOver(api);
    render(<Drawer store={store} />);
    await waitFor(() => expect(api.read).toHaveBeenCalled());
    emit("shell_1", { status: "killed" });
    await waitFor(() => expect(screen.queryByText("orchard 1")).toBeNull());
    expect(api.kill).toHaveBeenCalledWith("shell_1");
    expect(api.start).toHaveBeenCalledTimes(1);
  });

  it("keeps a typed-into tab, says why, and starts anew on the served project", async () => {
    vi.useFakeTimers();
    try {
      const orchard = shellApi();
      const ledger = shellApi();
      const reads: Array<(error: Error) => void> = [];
      orchard.api.read.mockImplementation(
        () => new Promise((_resolve, reject) => reads.push(reject))
      );
      const store = storeOver(orchard.api, { "/work/ledger": ledger.api });
      const view = render(<Drawer store={store} />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      act(() => terminals()[0]!.press("l"));
      view.rerender(<Drawer store={store} project="/work/ledger" visible={false} />);
      for (let failure = 0; failure < 3; failure += 1) {
        await act(async () => {
          reads[failure]!(new Error("gone"));
          await vi.advanceTimersByTimeAsync(2_000);
        });
      }
      expect(terminals()[0]!.written.join("")).toContain("this shell belonged to the previous one");
      expect(screen.getByText("orchard 1")).toBeDefined();
      expect(orchard.api.kill).toHaveBeenCalledWith("shell_1");
      expect(store.heldRoots()).toEqual([]);

      // With no project served the tab stays ended.
      view.rerender(<Drawer store={store} project={null} />);
      orchard.api.start.mockRejectedValueOnce(new Error("runtime gone"));
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "New shell" }));
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(ledger.api.start).not.toHaveBeenCalled();

      orchard.api.start.mockRejectedValueOnce(new Error("runtime gone"));
      view.rerender(<Drawer store={store} project="/work/ledger" visible={false} />);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "New shell" }));
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(ledger.api.start).toHaveBeenCalledTimes(1);
      expect(screen.getByText("ledger 1")).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("closes the drawer from its header", async () => {
    const { api } = shellApi();
    const onClose = vi.fn();
    render(<Drawer store={storeOver(api)} onClose={onClose} />);
    fireEvent.click(screen.getByLabelText("Close terminal"));
    expect(onClose).toHaveBeenCalled();
  });

  it("hides the drawer with its last tab", async () => {
    const { api } = shellApi();
    const onClose = vi.fn();
    render(<Drawer store={storeOver(api)} onClose={onClose} />);
    fireEvent.click(screen.getByLabelText("New terminal tab"));
    await waitFor(() => expect(screen.getAllByRole("tab")).toHaveLength(2));
    fireEvent.click(screen.getAllByLabelText(/^Close/)[0]!);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByLabelText(/^Close/)[0]!);
    expect(onClose).toHaveBeenCalledOnce();
  });
});
