// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TerminalPanel, type TerminalTaskApi } from "./TerminalPanel.js";
import { setUiPlatform } from "../../ui/ui-platform.js";

interface FakeTerminal {
  cols: number;
  rows: number;
  options: Record<string, unknown>;
  written: string[];
  disposed: boolean;
  selection: string;
  pasted: string[];
  keyHandler: ((event: KeyboardEvent) => boolean) | null;
  type(data: string): void;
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
    clearSelection(): void {
      this.selection = "";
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
    write: vi.fn(async (_taskId: string, _input: string) => true),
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

describe("TerminalPanel", () => {
  beforeEach(() => {
    fake.terminals.length = 0;
  });

  it("opens one login shell with the terminal's size and renders its raw output", async () => {
    const { api, emit } = shellApi();
    render(<TerminalPanel mode="light" connectionKey="c1" taskApi={api} />);
    await waitFor(() => expect(api.start).toHaveBeenCalledWith({ cols: 80, rows: 24 }));
    expect(screen.getByText("shell 1")).toBeDefined();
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
      render(<TerminalPanel mode="light" connectionKey="c1" taskApi={api} />);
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
      render(<TerminalPanel mode="light" connectionKey="c1" taskApi={api} />);
      await waitFor(() => expect(api.start).toHaveBeenCalled());
      const term = terminals()[0]!;
      expect(term.keyHandler?.(chord("v", { ctrlKey: true }))).toBe(false);
      await waitFor(() => expect(term.pasted).toEqual(["ls -la"]));
      const host = screen.getByLabelText("Terminal output");
      host.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      await waitFor(() => expect(term.pasted).toEqual(["ls -la", "ls -la"]));
    });
  });

  it("sends keystrokes raw and in order, without adding a newline", async () => {
    const { api } = shellApi();
    const gate: Array<(ok: boolean) => void> = [];
    api.write.mockImplementation(
      (_id: string, _input: string) => new Promise<boolean>((resolve) => gate.push(resolve))
    );
    render(<TerminalPanel mode="dark" connectionKey="c1" taskApi={api} />);
    await waitFor(() => expect(api.read).toHaveBeenCalled());
    const term = terminals()[0]!;
    term.type("l");
    term.type("s");
    term.type("\u001b[A");
    await waitFor(() => expect(api.write).toHaveBeenCalledTimes(1));
    expect(api.write).toHaveBeenLastCalledWith("shell_1", "l");
    gate[0]?.(true);
    // What was typed while the first write was in flight goes out as one ordered chunk.
    await waitFor(() => expect(api.write).toHaveBeenCalledTimes(2));
    expect(api.write).toHaveBeenLastCalledWith("shell_1", "s\u001b[A");
  });

  it("resizes the shell with the terminal", async () => {
    const { api } = shellApi();
    render(<TerminalPanel mode="light" connectionKey="c1" taskApi={api} />);
    await waitFor(() => expect(api.read).toHaveBeenCalled());
    act(() => terminals()[0]!.resize(132, 40));
    expect(api.resize).toHaveBeenCalledWith("shell_1", 132, 40);
  });

  it("keeps hidden tabs streaming and kills a closed tab's shell", async () => {
    const { api, emit } = shellApi();
    render(<TerminalPanel mode="light" connectionKey="c1" taskApi={api} />);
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
    render(<TerminalPanel mode="light" connectionKey="c1" taskApi={api} />);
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
    render(<TerminalPanel mode="light" connectionKey="c1" taskApi={api} />);
    await waitFor(() =>
      expect(terminals()[0]!.written.join("")).toContain("Could not start the shell: pty missing")
    );
    expect(await screen.findByRole("button", { name: "New shell" })).toBeDefined();
  });

  it("waits for a ready connection before starting a shell", async () => {
    const { api } = shellApi();
    const view = render(<TerminalPanel mode="light" connectionKey={null} taskApi={api} />);
    await act(async () => undefined);
    expect(api.start).not.toHaveBeenCalled();
    view.rerender(<TerminalPanel mode="light" connectionKey="c1" taskApi={api} />);
    await waitFor(() => expect(api.start).toHaveBeenCalledTimes(1));
  });

  it("starts a fresh shell when a failed start's connection is replaced", async () => {
    const { api } = shellApi();
    api.start.mockRejectedValueOnce(new Error("runtime asleep"));
    const view = render(<TerminalPanel mode="light" connectionKey="c1" taskApi={api} />);
    await waitFor(() =>
      expect(terminals()[0]!.written.join("")).toContain(
        "Could not start the shell: runtime asleep"
      )
    );
    view.rerender(<TerminalPanel mode="light" connectionKey="c2" taskApi={api} />);
    await waitFor(() => expect(api.start).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(api.read).toHaveBeenLastCalledWith("shell_1", 0, expect.any(Number))
    );
  });

  it("keeps a shell that exited on its own ended across a new connection", async () => {
    const { api, emit } = shellApi();
    const view = render(<TerminalPanel mode="light" connectionKey="c1" taskApi={api} />);
    await waitFor(() => expect(api.read).toHaveBeenCalled());
    emit("shell_1", { status: "completed", output: "", exitCode: 0 });
    await screen.findByRole("button", { name: "New shell" });
    view.rerender(<TerminalPanel mode="light" connectionKey="c2" taskApi={api} />);
    await act(async () => undefined);
    expect(api.start).toHaveBeenCalledTimes(1);
  });

  it("keeps a live shell across a new connection key", async () => {
    const { api } = shellApi();
    const view = render(<TerminalPanel mode="light" connectionKey="c1" taskApi={api} />);
    await waitFor(() => expect(api.read).toHaveBeenCalled());
    view.rerender(<TerminalPanel mode="light" connectionKey="c2" taskApi={api} />);
    await act(async () => undefined);
    expect(api.start).toHaveBeenCalledTimes(1);
    expect(api.kill).not.toHaveBeenCalled();
  });

  it("restarts a lost shell on the next connection key", async () => {
    vi.useFakeTimers();
    try {
      const { api } = shellApi();
      api.read.mockRejectedValueOnce(new Error("gone"));
      api.read.mockRejectedValueOnce(new Error("gone"));
      api.read.mockRejectedValueOnce(new Error("gone"));
      const view = render(<TerminalPanel mode="light" connectionKey="c1" taskApi={api} />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5_000);
      });
      expect(terminals()[0]!.written.join("")).toContain("Read failed");
      view.rerender(<TerminalPanel mode="light" connectionKey="c2" taskApi={api} />);
      await act(async () => undefined);
      expect(api.start).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("kills every shell when the panel goes away", async () => {
    const { api } = shellApi();
    const view = render(<TerminalPanel mode="light" connectionKey="c1" taskApi={api} />);
    await waitFor(() => expect(api.read).toHaveBeenCalled());
    view.unmount();
    expect(api.kill).toHaveBeenCalledWith("shell_1");
  });

  it("closes the drawer from its header", async () => {
    const { api } = shellApi();
    const onClose = vi.fn();
    render(<TerminalPanel mode="light" connectionKey="c1" taskApi={api} onClose={onClose} />);
    fireEvent.click(screen.getByLabelText("Close terminal"));
    expect(onClose).toHaveBeenCalled();
  });
});
