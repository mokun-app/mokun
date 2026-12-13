// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BrowserPane } from "./BrowserPane.js";
import { fakePort } from "./browser-test-support.js";
import { frameBody } from "../../test/fixtures/browser-frame.js";
import type { BrowserPanePort } from "./browser-pane-port.js";
import { createBrowserInputPump } from "./browser-input-pump.js";
import { BROWSER_FRAME_POLL, framePauseMs } from "./use-browser-frames.js";

const state = {
  url: "https://example.com/",
  title: "Example",
  loading: false,
  canGoBack: true,
  canGoForward: false,
  viewport: { width: 800, height: 600 }
};

describe("BrowserPane", () => {
  it("shows the empty state and navigates from the address field", async () => {
    const port = fakePort();
    render(
      <BrowserPane
        mode="light"
        state={null}
        port={port}
        visible
        sessionId="s1"
        onClose={() => {}}
      />
    );
    expect(screen.getByText("New page")).toBeTruthy();
    await waitFor(() => expect(port.readFrame).toHaveBeenCalled());
    const field = screen.getByRole("combobox", { name: "Address" });
    fireEvent.change(field, { target: { value: "example.com" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(port.navigate).toHaveBeenCalledWith({ url: "example.com" });
  });

  it("shows what the page is emulated as and resets it through the port", async () => {
    const port = fakePort();
    const emulated = {
      ...state,
      viewport: { width: 375, height: 812 },
      emulation: { device: "mobile", width: 375, height: 812, colorScheme: "dark" }
    };
    const { rerender } = render(
      <BrowserPane
        mode="light"
        state={emulated}
        port={port}
        visible
        sessionId="s1"
        onClose={() => {}}
      />
    );
    expect(
      await screen.findByRole("status", { name: "Page shown as Mobile · 375×812 · Dark" })
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reset emulation" }));
    expect(port.navigate).toHaveBeenLastCalledWith({ action: "resetEmulation" });

    rerender(
      <BrowserPane
        mode="light"
        state={state}
        port={port}
        visible
        sessionId="s1"
        onClose={() => {}}
      />
    );
    expect(screen.queryByRole("button", { name: "Reset emulation" })).toBeNull();
  });

  it("covers the page with the certificate warning and answers it through the port", async () => {
    const port = fakePort();
    const warned = {
      ...state,
      certificate: {
        url: "https://192.168.1.1/",
        host: "192.168.1.1",
        kind: "untrusted",
        code: "ERR_CERT_AUTHORITY_INVALID",
        canProceed: true
      }
    };
    render(
      <BrowserPane
        mode="light"
        state={warned}
        port={port}
        visible
        sessionId="s1"
        onClose={() => {}}
      />
    );
    expect(
      await screen.findByRole("alertdialog", { name: "Your connection is not private" })
    ).toBeTruthy();
    expect(screen.getByText("ERR_CERT_AUTHORITY_INVALID")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Proceed anyway (unsafe)" }));
    expect(port.navigate).toHaveBeenLastCalledWith({ action: "proceedUnsafe" });
    fireEvent.click(screen.getByRole("button", { name: "Back to safety" }));
    expect(port.navigate).toHaveBeenLastCalledWith({ action: "dismissWarning" });
  });

  it("offers no way past a certificate error no user may accept", async () => {
    const port = fakePort();
    const blocked = {
      ...state,
      certificate: {
        host: "bank.test",
        kind: "other",
        code: "ERR_CERT_REVOKED",
        canProceed: false
      }
    };
    render(
      <BrowserPane
        mode="light"
        state={blocked}
        port={port}
        visible
        sessionId="s1"
        onClose={() => {}}
      />
    );
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Proceed anyway (unsafe)" })).toBeNull();
    expect(screen.getByRole("button", { name: "Back to safety" })).toBeTruthy();
  });

  it("opens the cookie import by itself when the runtime offers it on a visible pane", async () => {
    const port = fakePort();
    const offer = { url: "https://example.com", title: "", cookieImport: "offer" };
    const { rerender } = render(
      <BrowserPane
        mode="light"
        state={offer}
        port={port}
        visible={false}
        sessionId="s1"
        onClose={() => {}}
      />
    );
    expect(screen.queryByRole("dialog", { name: "Import cookies from your browser" })).toBeNull();
    rerender(
      <BrowserPane
        mode="light"
        state={offer}
        port={port}
        visible
        sessionId="s1"
        onClose={() => {}}
      />
    );
    expect(
      await screen.findByRole("dialog", { name: "Import cookies from your browser" })
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(port.cookies).toHaveBeenCalledWith({ action: "dismiss" });
    // The scalar still says "offer" until the runtime's answer arrives: no second dialog.
    rerender(
      <BrowserPane
        mode="light"
        state={{ ...offer }}
        port={port}
        visible
        sessionId="s1"
        onClose={() => {}}
      />
    );
    expect(screen.queryByRole("dialog", { name: "Import cookies from your browser" })).toBeNull();
  });

  it("renders the latest frame as an image and gates navigation buttons", async () => {
    const created: Blob[] = [];
    const revoked: string[] = [];
    const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
    URL.createObjectURL = vi.fn((blob: Blob) => {
      created.push(blob);
      return `blob:frame-${created.length}`;
    });
    URL.revokeObjectURL = vi.fn((url: string) => {
      revoked.push(url);
    });
    const port = fakePort({ seq: 2, mime: "image/jpeg", width: 800, height: 600 });
    const { container, unmount } = render(
      <BrowserPane
        mode="light"
        state={state}
        port={port}
        visible
        sessionId="s1"
        onClose={() => {}}
      />
    );
    await waitFor(() =>
      expect(container.querySelector("img")?.getAttribute("src")).toBe("blob:frame-1")
    );
    expect(created[0]?.type).toBe("image/jpeg");
    expect(container.querySelector("iframe")).toBeNull();
    expect((screen.getByRole("button", { name: "Back" }) as HTMLButtonElement).disabled).toBe(
      false
    );
    expect((screen.getByRole("button", { name: "Forward" }) as HTMLButtonElement).disabled).toBe(
      true
    );
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(port.navigate).toHaveBeenCalledWith({ action: "back" });
    unmount();
    expect(revoked).toContain("blob:frame-1");
    URL.createObjectURL = original.create;
    URL.revokeObjectURL = original.revoke;
  });

  it("long-polls back to back and pauses only after a failure or without focus", () => {
    expect(framePauseMs(true, true)).toBe(0);
    expect(framePauseMs(true, false)).toBe(BROWSER_FRAME_POLL.unfocusedPauseMs);
    expect(framePauseMs(false, true)).toBe(BROWSER_FRAME_POLL.failurePauseMs);
    // Failures in a row back off, capped.
    expect(framePauseMs(false, true, 2)).toBe(BROWSER_FRAME_POLL.failurePauseMs * 2);
    expect(framePauseMs(false, true, 30)).toBe(BROWSER_FRAME_POLL.maxFailurePauseMs);
  });

  it("revokes every frame URL, also frames React never rendered", async () => {
    const focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const created: string[] = [];
    const revoked: string[] = [];
    const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
    URL.createObjectURL = vi.fn(() => {
      created.push(`blob:frame-${created.length + 1}`);
      return created[created.length - 1]!;
    });
    URL.revokeObjectURL = vi.fn((url: string) => {
      revoked.push(url);
    });
    let seq = 0;
    const port = fakePort();
    port.readFrame = vi.fn(async () => {
      seq += 1;
      return frameBody(
        { frame: { seq, mime: "image/jpeg", width: 800, height: 600 }, state: null },
        [0xff, 0xd8, 0xff, 0xe0]
      );
    });
    const { unmount } = render(
      <BrowserPane
        mode="light"
        state={state}
        port={port}
        visible
        sessionId="s1"
        onClose={() => {}}
      />
    );
    await waitFor(() => expect(created.length).toBeGreaterThan(3));
    unmount();
    await new Promise((resolve) => setTimeout(resolve, 0));
    // Every URL but at most one created by a read still in flight at unmount is revoked.
    expect(created.length - revoked.length).toBeLessThanOrEqual(1);
    URL.createObjectURL = original.create;
    URL.revokeObjectURL = original.revoke;
    focus.mockRestore();
  });

  it("sends the size again when the runtime's browser restarted", async () => {
    const focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
    URL.createObjectURL = vi.fn(() => "blob:frame");
    URL.revokeObjectURL = vi.fn();
    const seqs = [5, 6, 1];
    const port = fakePort();
    port.readFrame = vi.fn(async () => {
      const seq = seqs.shift();
      return seq === undefined
        ? frameBody({ frame: null, state: null }, [])
        : frameBody(
            { frame: { seq, mime: "image/jpeg", width: 800, height: 600 }, state: null },
            [0xff, 0xd8, 0xff, 0xe0]
          );
    });
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, value: 640 });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", {
      configurable: true,
      value: 480
    });
    const observers = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class {
      observe(): void {}
      disconnect(): void {}
      unobserve(): void {}
    } as unknown as typeof ResizeObserver;
    try {
      const { unmount } = render(
        <BrowserPane
          mode="light"
          state={state}
          port={port}
          visible
          sessionId="s1"
          onClose={() => {}}
        />
      );
      await waitFor(() => expect(port.resize).toHaveBeenCalledTimes(2));
      expect(port.resize).toHaveBeenLastCalledWith(640, 480, expect.any(Number));
      unmount();
    } finally {
      focus.mockRestore();
      URL.createObjectURL = original.create;
      URL.revokeObjectURL = original.revoke;
      globalThis.ResizeObserver = observers;
      delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
      delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
    }
  });

  it("asks the runtime to wait for the next frame", async () => {
    const port = fakePort();
    render(
      <BrowserPane
        mode="light"
        state={null}
        port={port}
        visible
        sessionId="s1"
        onClose={() => {}}
      />
    );
    await waitFor(() => expect(port.readFrame).toHaveBeenCalledWith(0, BROWSER_FRAME_POLL.waitMs));
  });
});

describe("BrowserPane tabs and full screen", () => {
  const withTabs = {
    ...state,
    tabs: [
      { id: "tab-1", title: "Example", url: "https://example.com/", active: true },
      { id: "tab-2", title: "", url: "https://docs.example.org/", active: false }
    ]
  };

  it("selects, closes and opens tabs through the navigation port", () => {
    const port = fakePort();
    render(
      <BrowserPane
        mode="light"
        state={withTabs}
        port={port}
        visible
        sessionId="s1"
        onClose={() => {}}
      />
    );
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    expect(screen.getByRole("tab", { name: /Example/ }).getAttribute("aria-selected")).toBe("true");
    const docs = screen.getByRole("tab", { name: /docs\.example\.org/ });
    expect(docs.getAttribute("aria-selected")).toBe("false");
    fireEvent.click(docs);
    expect(port.navigate).toHaveBeenCalledWith({ action: "selectTab", tabId: "tab-2" });
    fireEvent.click(screen.getByRole("button", { name: "Close docs.example.org" }));
    expect(port.navigate).toHaveBeenCalledWith({ action: "closeTab", tabId: "tab-2" });
    fireEvent.click(screen.getByRole("button", { name: "New tab" }));
    expect(port.navigate).toHaveBeenCalledWith({ action: "newTab" });
    expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Address" }));
  });

  it("offers full screen only when a split is possible; Escape leaves it first", () => {
    const onToggleExpanded = vi.fn();
    const onClose = vi.fn();
    const { rerender } = render(
      <BrowserPane
        mode="light"
        state={withTabs}
        port={fakePort()}
        visible
        sessionId="s1"
        onClose={onClose}
        allowsSplit={false}
        onToggleExpanded={onToggleExpanded}
      />
    );
    expect(screen.queryByRole("button", { name: "Fill the window" })).toBeNull();
    rerender(
      <BrowserPane
        mode="light"
        state={withTabs}
        port={fakePort()}
        visible
        sessionId="s1"
        onClose={onClose}
        allowsSplit
        expanded
        onToggleExpanded={onToggleExpanded}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Show the chat" }));
    expect(onToggleExpanded).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onToggleExpanded).toHaveBeenCalledTimes(2);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("BrowserPane element picker", () => {
  it("toggles picking, routes a page click to a pick and hands the result to the composer", async () => {
    const original = {
      create: URL.createObjectURL,
      revoke: URL.revokeObjectURL,
      observer: globalThis.ResizeObserver
    };
    URL.createObjectURL = vi.fn(() => "blob:frame");
    URL.revokeObjectURL = vi.fn();
    // jsdom has no layout: give the page area a size so clicks map to the viewport.
    globalThis.ResizeObserver = class {
      observe(): void {}
      disconnect(): void {}
      unobserve(): void {}
    } as unknown as typeof ResizeObserver;
    const sizes = [
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800),
      vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600)
    ];
    const port = fakePort({ seq: 2, mime: "image/jpeg", width: 800, height: 600 });
    const onElementPicked = vi.fn(() => ({ ok: true as const }));
    const onClose = vi.fn();
    const { container, rerender, unmount } = render(
      <BrowserPane
        mode="light"
        state={state}
        port={port}
        visible
        sessionId="s1"
        onClose={onClose}
        onElementPicked={onElementPicked}
      />
    );
    await waitFor(() => expect(container.querySelector("img")).not.toBeNull());
    fireEvent.click(screen.getByRole("radio", { name: "Select an element" }));
    expect(port.setPicking).toHaveBeenCalledWith(true);
    rerender(
      <BrowserPane
        mode="light"
        state={{ ...state, picking: true }}
        port={port}
        visible
        sessionId="s1"
        onClose={onClose}
        onElementPicked={onElementPicked}
      />
    );
    await waitFor(() =>
      expect(
        screen.getByRole("radio", { name: "Select an element" }).getAttribute("aria-checked")
      ).toBe("true")
    );
    expect(screen.getByText(/Click an element to reference it/)).toBeTruthy();
    // Escape cancels picking instead of hiding the pane.
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(port.setPicking).toHaveBeenLastCalledWith(false);
    expect(onClose).not.toHaveBeenCalled();
    await waitFor(() => expect(port.setPicking).toHaveBeenCalledTimes(2));

    fireEvent.pointerDown(screen.getByRole("application"), {
      clientX: 120,
      clientY: 80,
      button: 0
    });
    expect(port.pickElement).toHaveBeenCalledWith(120, 80);
    expect(port.input).not.toHaveBeenCalledWith(expect.objectContaining({ kind: "down" }));
    await waitFor(() =>
      expect(onElementPicked).toHaveBeenCalledWith(expect.objectContaining({ id: "att-1" }))
    );

    unmount();
    for (const spy of sizes) spy.mockRestore();
    URL.createObjectURL = original.create;
    URL.revokeObjectURL = original.revoke;
    globalThis.ResizeObserver = original.observer;
  });

  it("lists saved workflows and runs one from the menu", async () => {
    const port = fakePort();
    port.listWorkflows = vi.fn(async () => [{ name: "Login", stepCount: 2, updatedAt: 5 }]);
    render(
      <BrowserPane
        mode="light"
        state={state}
        port={port}
        visible
        sessionId="s1"
        onClose={() => {}}
      />
    );
    await waitFor(() => expect(port.listWorkflows).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "More browser actions" }));
    fireEvent.click(screen.getByText("Flows"));
    fireEvent.click(await screen.findByText("Login"));
    await waitFor(() => expect(port.runWorkflow).toHaveBeenCalledWith("Login"));
  });

  it("records a new workflow through the name dialog", async () => {
    const port = fakePort();
    render(
      <BrowserPane
        mode="light"
        state={state}
        port={port}
        visible
        sessionId="s1"
        onClose={() => {}}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "More browser actions" }));
    fireEvent.click(screen.getByText("Flows"));
    fireEvent.click(await screen.findByText("Record a new flow…"));
    const input = await screen.findByLabelText("Flow name");
    fireEvent.change(input, { target: { value: "Signup" } });
    fireEvent.click(screen.getByRole("button", { name: "Start recording" }));
    await waitFor(() => expect(port.recordWorkflow).toHaveBeenCalledWith("start", "Signup"));
  });
});

describe("browser input pump", () => {
  it("sends one at a time in order and collapses bursts meanwhile", async () => {
    const sent: unknown[] = [];
    let release: () => void = () => {};
    const deliver = vi.fn(
      (input: unknown) =>
        new Promise<Record<string, never>>((resolve) => {
          sent.push(input);
          release = () => resolve({});
        })
    );
    const pump = createBrowserInputPump(deliver);
    pump.send({ kind: "click", x: 1, y: 1 });
    pump.send({ kind: "move", x: 1, y: 1 });
    pump.send({ kind: "move", x: 2, y: 2 });
    pump.send({ kind: "wheel", x: 2, y: 2, deltaX: 0, deltaY: 10 });
    pump.send({ kind: "wheel", x: 3, y: 3, deltaX: 1, deltaY: 5 });
    pump.send({ kind: "text", text: "a" });
    pump.send({ kind: "text", text: "b" });
    expect(deliver).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 4; i += 1) {
      release();
      await Promise.resolve();
      await Promise.resolve();
    }
    expect(sent).toEqual([
      { kind: "click", x: 1, y: 1 },
      { kind: "move", x: 2, y: 2 },
      { kind: "wheel", x: 3, y: 3, deltaX: 1, deltaY: 15 },
      { kind: "text", text: "ab" }
    ]);
  });

  it("drops pending input once stopped", async () => {
    const deliver = vi.fn(async () => ({}));
    const pump = createBrowserInputPump(deliver);
    pump.stop();
    pump.send({ kind: "text", text: "a" });
    await Promise.resolve();
    expect(deliver).not.toHaveBeenCalled();
  });

  it("answers a copy with the selection after the input queued before it", async () => {
    const order: string[] = [];
    const pump = createBrowserInputPump(async (input) => {
      order.push(input.kind);
      return input.kind === "copy" ? { text: "picked text" } : {};
    });
    pump.send({ kind: "text", text: "a" });
    await expect(pump.ask({ kind: "copy" })).resolves.toBe("picked text");
    expect(order).toEqual(["text", "copy"]);
  });

  it("answers an unanswered copy with nothing once stopped", async () => {
    const pump = createBrowserInputPump(() => new Promise(() => undefined));
    pump.send({ kind: "text", text: "a" });
    const asked = pump.ask({ kind: "cut" });
    pump.stop();
    await expect(asked).resolves.toBe("");
    await expect(pump.ask({ kind: "copy" })).resolves.toBe("");
  });
});

describe("browser pane clipboard", () => {
  async function paneWithFrame(
    port: BrowserPanePort
  ): Promise<{ page: HTMLElement; done: () => void }> {
    const focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
    URL.createObjectURL = vi.fn(() => "blob:frame");
    URL.revokeObjectURL = vi.fn();
    const { container, unmount } = render(
      <BrowserPane
        mode="light"
        state={state}
        port={port}
        visible
        sessionId="s1"
        onClose={() => {}}
      />
    );
    await waitFor(() => expect(container.querySelector("img")).not.toBeNull());
    return {
      page: screen.getByRole("application"),
      done: () => {
        unmount();
        URL.createObjectURL = original.create;
        URL.revokeObjectURL = original.revoke;
        focus.mockRestore();
      }
    };
  }

  const frame = { seq: 1, mime: "image/jpeg", width: 800, height: 600 };

  it("sends the text of a paste event and leaves the paste shortcut to the webview", async () => {
    const port = fakePort(frame);
    const { page, done } = await paneWithFrame(port);
    const shortcut = fireEvent.keyDown(page, { key: "v", ctrlKey: true });
    expect(shortcut).toBe(true);
    const data = { getData: (type: string) => (type === "text/plain" ? "Grace Hopper" : "") };
    fireEvent.paste(page, { clipboardData: data });
    await waitFor(() =>
      expect(port.input).toHaveBeenCalledWith({ kind: "paste", text: "Grace Hopper" })
    );
    expect(port.input).not.toHaveBeenCalledWith(expect.objectContaining({ kind: "key" }));
    done();
  });

  it("writes the page's selection to the system clipboard on copy", async () => {
    const written: string[] = [];
    const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => void written.push(text) }
    });
    const port = fakePort(frame);
    port.input = vi.fn(async (event) => (event.kind === "copy" ? { text: "selected words" } : {}));
    const { page, done } = await paneWithFrame(port);
    expect(fireEvent.keyDown(page, { key: "c", metaKey: true })).toBe(false);
    await waitFor(() => expect(written).toEqual(["selected words"]));
    expect(port.input).toHaveBeenCalledWith({ kind: "copy" });
    done();
    if (original) Object.defineProperty(navigator, "clipboard", original);
    else Reflect.deleteProperty(navigator, "clipboard");
  });
});

describe("BrowserPane launchpad", () => {
  const launchpad = {
    servers: [
      {
        url: "http://localhost:5173/",
        port: 5173,
        taskId: "t1",
        command: "vite",
        startedAt: 1,
        scriptName: "web"
      }
    ],
    scripts: [],
    recent: []
  };

  it("replaces the empty page with the chat's servers and opens one", async () => {
    const port = fakePort();
    vi.mocked(port.launchpad).mockResolvedValue(launchpad);
    render(
      <BrowserPane
        mode="light"
        state={null}
        port={port}
        visible
        sessionId="s1"
        onClose={() => {}}
      />
    );
    fireEvent.click(await screen.findByRole("button", { name: "Open localhost:5173" }));
    expect(port.navigate).toHaveBeenCalledWith({ url: "http://localhost:5173/" });
  });

  it("shows the launchpad in a blank new tab too", async () => {
    const port = fakePort();
    vi.mocked(port.launchpad).mockResolvedValue(launchpad);
    render(
      <BrowserPane
        mode="light"
        state={{ ...state, url: "about:blank", title: "", loading: false }}
        port={port}
        visible
        sessionId="s1"
        onClose={() => {}}
      />
    );
    fireEvent.click(await screen.findByRole("button", { name: "Open localhost:5173" }));
    expect(port.navigate).toHaveBeenCalledWith({ url: "http://localhost:5173/" });
  });

  it("names the server before the path while its page is open", async () => {
    const port = fakePort();
    vi.mocked(port.launchpad).mockResolvedValue(launchpad);
    render(
      <BrowserPane
        mode="light"
        state={{ ...state, url: "http://localhost:5173/login" }}
        port={port}
        visible
        sessionId="s1"
        onClose={() => {}}
      />
    );
    expect(await screen.findByText("web :5173")).toBeTruthy();
    expect((screen.getByRole("combobox", { name: "Address" }) as HTMLInputElement).value).toBe(
      "/login"
    );
    fireEvent.focus(screen.getByRole("combobox", { name: "Address" }));
    await waitFor(() =>
      expect((screen.getByRole("combobox", { name: "Address" }) as HTMLInputElement).value).toBe(
        "http://localhost:5173/login"
      )
    );
    expect(screen.queryByText("web :5173")).toBeNull();
  });
});
