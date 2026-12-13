// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { McpAppCard } from "./McpAppCard.js";
import {
  clampMcpAppHeight,
  MCP_APP_MAX_HEIGHT,
  MCP_APP_PAGE_REPLY,
  readMcpAppPageMessage,
  type McpAppHostActions
} from "./mcp-app-host.js";

const binding = { serverId: "weather", toolName: "show_weather", resourceUri: "ui://weather/view" };

function hostActions(overrides: Partial<McpAppHostActions> = {}): McpAppHostActions {
  return {
    getView: vi
      .fn()
      .mockResolvedValue({ ok: true, html: "<!doctype html><p>page</p>", prefersBorder: true }),
    callTool: vi
      .fn()
      .mockResolvedValue({ result: { content: [{ type: "text", text: "refreshed" }] } }),
    stageView: vi
      .fn()
      .mockResolvedValue("mokun-mcp-app://localhost/0123456789abcdef0123456789abcdef"),
    releaseView: vi.fn(),
    openExternal: vi.fn(),
    ...overrides
  };
}

function pageMessage(frame: HTMLIFrameElement, data: unknown): void {
  window.dispatchEvent(new MessageEvent("message", { data, source: frame.contentWindow }));
}

describe("McpAppCard", () => {
  it("frames the staged runtime page in an opaque sandbox and relays tool calls", async () => {
    const actions = hostActions();
    render(<McpAppCard mode="light" toolCallId="call-1" binding={binding} actions={actions} />);
    const frame = (await screen.findByTitle("show_weather view")) as HTMLIFrameElement;
    expect(actions.getView).toHaveBeenCalledWith("call-1", "light");
    expect(actions.stageView).toHaveBeenCalledWith("<!doctype html><p>page</p>");
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
    expect(frame.getAttribute("src")).toMatch(/^mokun-mcp-app:/);

    const posted = vi.spyOn(frame.contentWindow!, "postMessage");
    act(() =>
      pageMessage(frame, {
        type: "mokun-mcp-app",
        kind: "callTool",
        callId: "call-7",
        name: "refresh_weather",
        arguments: { city: "Bern" }
      })
    );
    await waitFor(() =>
      expect(posted).toHaveBeenCalledWith(
        {
          type: MCP_APP_PAGE_REPLY,
          callId: "call-7",
          result: { content: [{ type: "text", text: "refreshed" }] }
        },
        "*"
      )
    );
    expect(actions.callTool).toHaveBeenCalledWith("call-1", "refresh_weather", { city: "Bern" });

    act(() => pageMessage(frame, { type: "mokun-mcp-app", kind: "size", height: 320 }));
    expect(frame.style.height).toBe("320px");
    act(() =>
      pageMessage(frame, { type: "mokun-mcp-app", kind: "openLink", url: "file:///etc/passwd" })
    );
    act(() =>
      pageMessage(frame, { type: "mokun-mcp-app", kind: "openLink", url: "https://example.com/" })
    );
    // No user activation: the link waits for the person's confirmation.
    expect(actions.openExternal).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(actions.openExternal).toHaveBeenCalledTimes(1);
    expect(actions.openExternal).toHaveBeenCalledWith("https://example.com/");

    // Messages from any other window are ignored.
    window.dispatchEvent(
      new MessageEvent("message", { data: { type: "mokun-mcp-app", kind: "size", height: 900 } })
    );
    expect(frame.style.height).toBe("320px");
  });

  it("shows the failure with a Retry that reloads the view without re-running the tool", async () => {
    const getView = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: "server down" })
      .mockResolvedValueOnce({ ok: true, html: "<p>ok</p>", prefersBorder: false });
    const actions = hostActions({ getView });
    render(<McpAppCard mode="dark" toolCallId="call-2" binding={binding} actions={actions} />);
    expect(await screen.findByText(/server down/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByTitle("show_weather view");
    expect(getView).toHaveBeenCalledTimes(2);
    expect(getView).toHaveBeenLastCalledWith("call-2", "dark");
    expect(actions.callTool).not.toHaveBeenCalled();
  });
});

describe("McpAppCard open-link gate", () => {
  const link = (frame: HTMLIFrameElement, url: string): void =>
    act(() => pageMessage(frame, { type: "mokun-mcp-app", kind: "openLink", url }));
  const setActivation = (isActive: boolean | undefined): void => {
    Object.defineProperty(navigator, "userActivation", {
      configurable: true,
      value: isActive === undefined ? undefined : { isActive }
    });
  };
  afterEach(() => setActivation(undefined));

  async function mountFrame(actions: McpAppHostActions): Promise<HTMLIFrameElement> {
    render(<McpAppCard mode="light" toolCallId="call-9" binding={binding} actions={actions} />);
    return (await screen.findByTitle("show_weather view")) as HTMLIFrameElement;
  }

  it("shows the full address and opens nothing until confirmed; cancel drops it", async () => {
    const actions = hostActions();
    const frame = await mountFrame(actions);
    link(frame, "https://example.com/a/very/long/path?token=1");
    expect(await screen.findByText("https://example.com/a/very/long/path?token=1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(actions.openExternal).not.toHaveBeenCalled();
  });

  it("drops further requests while one confirmation is pending", async () => {
    const actions = hostActions();
    const frame = await mountFrame(actions);
    link(frame, "https://first.example/");
    link(frame, "https://second.example/");
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(actions.openExternal).toHaveBeenCalledTimes(1);
    expect(actions.openExternal).toHaveBeenCalledWith("https://first.example/");
  });

  it("drops a pending confirmation when the view fails, so later links are asked again", async () => {
    const actions = hostActions();
    const frame = await mountFrame(actions);
    link(frame, "https://first.example/");
    expect(screen.getByRole("button", { name: "Open" })).toBeTruthy();
    act(() => pageMessage(frame, { type: "mokun-mcp-app", kind: "error", message: "boom" }));
    expect(await screen.findByText(/boom/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    const next = (await screen.findByTitle("show_weather view")) as HTMLIFrameElement;
    expect(screen.queryByRole("button", { name: "Open" })).toBeNull();
    link(next, "https://second.example/");
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(actions.openExternal).toHaveBeenCalledTimes(1);
    expect(actions.openExternal).toHaveBeenCalledWith("https://second.example/");
  });

  it("opens right away after a user gesture, once per gesture", async () => {
    setActivation(true);
    const actions = hostActions();
    const frame = await mountFrame(actions);
    link(frame, "https://example.com/");
    expect(actions.openExternal).toHaveBeenCalledWith("https://example.com/");
    link(frame, "https://example.org/");
    expect(actions.openExternal).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Open" })).toBeTruthy();
  });

  it("refuses loopback and private hosts without asking, even after a gesture", async () => {
    setActivation(true);
    const actions = hostActions();
    const frame = await mountFrame(actions);
    for (const url of [
      "http://localhost:8080/x",
      "http://127.0.0.1/",
      "http://[::1]/",
      "http://192.168.1.1/",
      "http://10.0.0.5/",
      "http://172.20.0.1/",
      "http://169.254.169.254/",
      "http://printer.local/"
    ]) {
      link(frame, url);
    }
    expect(actions.openExternal).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Open" })).toBeNull();
  });
});

describe("MCP App page messages", () => {
  it("narrows page messages and clamps heights", () => {
    expect(readMcpAppPageMessage({ type: "other", kind: "ready" })).toBeNull();
    expect(
      readMcpAppPageMessage({ type: "mokun-mcp-app", kind: "size", height: Number.NaN })
    ).toBeNull();
    expect(
      readMcpAppPageMessage({ type: "mokun-mcp-app", kind: "callTool", callId: "c", name: "t" })
    ).toEqual({
      kind: "callTool",
      callId: "c",
      name: "t",
      arguments: {}
    });
    expect(clampMcpAppHeight(10_000)).toBe(MCP_APP_MAX_HEIGHT);
  });
});
