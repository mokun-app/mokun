// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { readBrowserDevtools } from "../../domain/browser-devtools.js";
import { BrowserDevtoolsDrawer } from "./BrowserDevtoolsDrawer.js";
import { fakePort } from "./browser-test-support.js";

const answer = readBrowserDevtools(
  {
    success: true,
    tabId: "t1",
    cursor: "c1",
    console: {
      rows: [
        { seq: 1, kind: "log", level: "info", text: "[vite] connected.", at: 1 },
        {
          seq: 2,
          kind: "exception",
          level: "error",
          text: "TypeError: x",
          at: 2,
          url: "https://a.test/app.ts",
          line: 7
        }
      ],
      counts: { error: 1, warning: 0, info: 1, debug: 0, total: 2 },
      omitted: 0
    },
    network: {
      rows: [
        { seq: 1, method: "POST", url: "https://a.test/api/session", at: 3, status: 401, ok: false }
      ],
      counts: { total: 1, failed: 1, pending: 0 },
      omitted: 0
    }
  },
  ""
);

function mount() {
  const port = fakePort();
  port.devtools = vi.fn(async () => answer);
  const onPickRow = vi.fn();
  const onClose = vi.fn();
  const onPageEvent = vi.fn();
  render(
    <div onPointerDown={onPageEvent} onKeyDown={onPageEvent}>
      <BrowserDevtoolsDrawer
        mode="light"
        port={port}
        sessionId="s1"
        tabId="t1"
        logRevision={1}
        onPickRow={onPickRow}
        onClose={onClose}
      />
    </div>
  );
  return { port, onPickRow, onClose, onPageEvent };
}

describe("BrowserDevtoolsDrawer", () => {
  it("shows console rows with source and the error badge, and switches to the network", async () => {
    mount();
    await screen.findByText("TypeError: x");
    expect(screen.getByText("app.ts:7")).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Console/ }).textContent).toContain("1");
    fireEvent.click(screen.getByRole("tab", { name: /Network/ }));
    expect(screen.getByText("POST /api/session")).toBeTruthy();
    expect(screen.queryByText("TypeError: x")).toBeNull();
  });

  it("sends a row to the chat with the tab it belongs to", async () => {
    const { onPickRow } = mount();
    await screen.findByText("TypeError: x");
    fireEvent.click(screen.getAllByRole("button", { name: "Attach this row to the chat" })[1]!);
    expect(onPickRow).toHaveBeenCalledWith({ list: "console", seq: 2, tabId: "t1" });
  });

  it("attaches the newest error from the header", async () => {
    const { onPickRow } = mount();
    await screen.findByText("TypeError: x");
    fireEvent.click(screen.getByRole("button", { name: "Attach error to chat" }));
    expect(onPickRow).toHaveBeenCalledWith({ list: "console", seq: 2, tabId: "t1" });
  });

  it("hides the header button while the log has no error", async () => {
    const port = fakePort();
    port.devtools = vi.fn(async () =>
      readBrowserDevtools(
        {
          success: true,
          tabId: "t1",
          cursor: "c",
          console: { rows: [], counts: {}, omitted: 0 },
          network: { rows: [], counts: {}, omitted: 0 }
        },
        ""
      )
    );
    render(
      <BrowserDevtoolsDrawer
        mode="light"
        port={port}
        sessionId="s1"
        tabId="t1"
        logRevision={0}
        onPickRow={() => {}}
        onClose={() => {}}
      />
    );
    await screen.findByText("No console messages");
    expect(screen.queryByRole("button", { name: "Attach error to chat" })).toBeNull();
  });

  it("keeps pointer and key events away from the page and closes on Escape", async () => {
    const { onClose, onPageEvent } = mount();
    const tab = await screen.findByRole("tab", { name: /Network/ });
    fireEvent.pointerDown(tab);
    fireEvent.keyDown(tab, { key: "a" });
    expect(onPageEvent).not.toHaveBeenCalled();
    fireEvent.keyDown(tab, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("lets the shortcut chord reach the page handler", async () => {
    const { onPageEvent } = mount();
    const tab = await screen.findByRole("tab", { name: /Network/ });
    fireEvent.keyDown(tab, { key: "i", code: "KeyI", ctrlKey: true, altKey: true });
    expect(onPageEvent).toHaveBeenCalledTimes(1);
  });

  it("is an overlay: absolute inside the page area, never a resize", async () => {
    const { port } = mount();
    const region = await screen.findByRole("region", { name: "DevTools" });
    expect(region.style.position).toBe("absolute");
    expect(region.style.bottom).toBe("0px");
    await waitFor(() => expect(port.resize).not.toHaveBeenCalled());
  });
});
