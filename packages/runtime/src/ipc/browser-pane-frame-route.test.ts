import { describe, expect, it } from "vitest";
import { encodeBrowserPaneFrameResponse } from "./browser-pane-frame-route.js";

function decode(body: Buffer): { head: Record<string, unknown>; image: Buffer } {
  const length = body.readUInt32BE(0);
  return {
    head: JSON.parse(body.subarray(4, 4 + length).toString("utf8")) as Record<string, unknown>,
    image: body.subarray(4 + length)
  };
}

describe("browser pane frame wire", () => {
  it("frames a JSON head and the raw image", () => {
    const image = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01]);
    const state = {
      url: "https://ä.example/",
      title: "Grüße",
      loading: false,
      canGoBack: false,
      canGoForward: false,
      viewport: { width: 900, height: 700 },
      tabs: [{ id: "tab-1", title: "Grüße", url: "https://ä.example/", active: true }]
    };
    const body = encodeBrowserPaneFrameResponse(
      {
        seq: 4,
        mime: "image/jpeg",
        image,
        width: 900,
        height: 700,
        url: state.url,
        title: state.title
      },
      state
    );
    const { head, image: tail } = decode(body);
    expect(head).toEqual({
      frame: {
        seq: 4,
        mime: "image/jpeg",
        width: 900,
        height: 700,
        url: state.url,
        title: "Grüße"
      },
      state
    });
    expect(tail.equals(image)).toBe(true);
  });

  it("sends only the head without a frame", () => {
    const { head, image } = decode(encodeBrowserPaneFrameResponse(null, null));
    expect(head).toEqual({ frame: null, state: null });
    expect(image.length).toBe(0);
  });
});
