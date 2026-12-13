import { afterEach, describe, expect, it, vi } from "vitest";
import { Channel } from "./channel";

class FakeSocket {
  static readonly OPEN = 1;
  static instance: FakeSocket;
  readyState = 1;
  sent: string[] = [];
  onopen: (() => void) | undefined;
  onerror: (() => void) | undefined;
  onmessage: ((event: { data: string }) => void) | undefined;
  onclose: (() => void) | undefined;
  constructor(readonly url: string) {
    FakeSocket.instance = this;
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {}
}

afterEach(() => {
  vi.unstubAllGlobals();
});

async function openChannel() {
  vi.stubGlobal("WebSocket", FakeSocket);
  const opening = Channel.open("ws://127.0.0.1:1/x");
  FakeSocket.instance.onopen?.();
  return await opening;
}

describe("Channel", () => {
  it("reports an unreachable relay as an error that the connect page can localize", async () => {
    vi.stubGlobal("WebSocket", FakeSocket);
    const opening = Channel.open("ws://127.0.0.1:1/x");
    FakeSocket.instance.onerror?.();
    await expect(opening).rejects.toMatchObject({ key: "relayUnreachable" });
  });

  it("answers a command with its id and sends events without one", async () => {
    const channel = await openChannel();
    channel.onCommand = async (method) => ({ echoed: method });
    FakeSocket.instance.onmessage?.({ data: JSON.stringify({ id: 4, method: "chrome.tabs.get" }) });
    await vi.waitFor(() => expect(FakeSocket.instance.sent).toHaveLength(1));
    expect(JSON.parse(FakeSocket.instance.sent[0]!)).toEqual({
      id: 4,
      result: { echoed: "chrome.tabs.get" }
    });
    channel.sendEvent("mokun.paired", { token: "t" });
    expect(JSON.parse(FakeSocket.instance.sent[1]!)).toEqual({
      method: "mokun.paired",
      params: { token: "t" }
    });
  });

  it("answers a failing command with an error", async () => {
    const channel = await openChannel();
    channel.onCommand = async () => {
      throw new Error("Tab 9 is not owned by this client");
    };
    FakeSocket.instance.onmessage?.({ data: JSON.stringify({ id: 5, method: "x" }) });
    await vi.waitFor(() => expect(FakeSocket.instance.sent).toHaveLength(1));
    expect(JSON.parse(FakeSocket.instance.sent[0]!)).toEqual({
      id: 5,
      error: "Tab 9 is not owned by this client"
    });
  });

  it("closes on a message that is not JSON", async () => {
    const channel = await openChannel();
    const closed = vi.fn();
    channel.onClose = closed;
    FakeSocket.instance.onmessage?.({ data: "not json" });
    expect(closed).toHaveBeenCalledOnce();
    expect(channel.closed).toBe(true);
  });
});
