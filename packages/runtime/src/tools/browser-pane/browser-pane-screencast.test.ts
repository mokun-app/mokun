import type { CDPSession } from "playwright";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BROWSER_PANE_FRAME_WAIT_MAX_MS,
  BROWSER_PANE_STILL_MS,
  BrowserPaneFrameStore,
  BrowserPaneScreencast,
  sniffFrameMime,
  createThrottledNotifier,
  jpegDimensions,
  pngDimensions
} from "./browser-pane-screencast.js";

function fakeJpeg(width: number, height: number): Buffer {
  const app0 = [0xff, 0xe0, 0x00, 0x10, ...new Array<number>(14).fill(0)];
  const sof0 = [
    0xff,
    0xc0,
    0x00,
    0x11,
    0x08,
    height >> 8,
    height & 0xff,
    width >> 8,
    width & 0xff,
    0x03,
    ...new Array<number>(9).fill(0)
  ];
  return Buffer.from([0xff, 0xd8, ...app0, ...sof0, 0xff, 0xd9]);
}

function fakePng(width: number, height: number): Buffer {
  const bytes = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

describe("image dimensions", () => {
  it("reads JPEG SOF and PNG IHDR sizes", () => {
    expect(jpegDimensions(fakeJpeg(1280, 800))).toEqual({ width: 1280, height: 800 });
    expect(pngDimensions(fakePng(2560, 1600))).toEqual({ width: 2560, height: 1600 });
  });

  it("returns null for non-images", () => {
    expect(jpegDimensions(Buffer.from("hello world, not a jpeg"))).toBeNull();
    expect(pngDimensions(Buffer.from("short"))).toBeNull();
  });

  it("sniffs the frame format", () => {
    expect(sniffFrameMime(fakeJpeg(2, 2))).toBe("image/jpeg");
    expect(sniffFrameMime(fakePng(2, 2))).toBe("image/png");
    expect(sniffFrameMime(Buffer.from("<html>"))).toBeNull();
  });
});

const frame = (data: string) => ({
  image: Buffer.from(data),
  mime: "image/jpeg" as const,
  width: 1,
  height: 1,
  url: "u",
  title: "t"
});

describe("BrowserPaneFrameStore", () => {
  it("keeps the latest frame with a monotonic sequence", () => {
    const store = new BrowserPaneFrameStore();
    expect(store.read(0)).toBeNull();
    const first = store.push(frame("a"));
    expect(first).toMatchObject({ seq: 1, mime: "image/jpeg" });
    store.push(frame("b"));
    expect(store.read(0)?.image.toString()).toBe("b");
    expect(store.read(1)?.seq).toBe(2);
    expect(store.read(2)).toBeNull();
    store.clear();
    expect(store.read(0)).toBeNull();
    expect(store.push(frame("c")).seq).toBe(3);
  });
});

describe("BrowserPaneFrameStore long poll", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("answers at once when a newer frame exists", async () => {
    const store = new BrowserPaneFrameStore();
    store.push(frame("a"));
    expect((await store.next(0, 1_000))?.image.toString()).toBe("a");
  });

  it("answers as soon as the next frame arrives", async () => {
    vi.useFakeTimers();
    const store = new BrowserPaneFrameStore();
    store.push(frame("a"));
    const pending = store.next(1, 1_000);
    vi.advanceTimersByTime(30);
    store.push(frame("b"));
    expect((await pending)?.seq).toBe(2);
  });

  it("returns null on timeout, clear and abort", async () => {
    vi.useFakeTimers();
    const store = new BrowserPaneFrameStore();
    const timedOut = store.next(0, 200);
    vi.advanceTimersByTime(200);
    expect(await timedOut).toBeNull();

    const cleared = store.next(0, 1_000);
    store.clear();
    expect(await cleared).toBeNull();

    const controller = new AbortController();
    const aborted = store.next(0, 1_000, controller.signal);
    controller.abort();
    expect(await aborted).toBeNull();
  });

  it("reads a cursor from an earlier store from the start", async () => {
    const store = new BrowserPaneFrameStore();
    store.push(frame("a"));
    // A client still holding seq 5000 from before a runtime restart.
    expect((await store.next(5_000, 1_000))?.seq).toBe(1);
  });

  it("caps the wait", async () => {
    vi.useFakeTimers();
    const store = new BrowserPaneFrameStore();
    let settled = false;
    void store.next(0, 60_000).then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(BROWSER_PANE_FRAME_WAIT_MAX_MS);
    expect(settled).toBe(true);
  });
});

describe("createThrottledNotifier", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("fires on the leading edge and coalesces the rest into one trailing call", () => {
    vi.useFakeTimers();
    const notify = vi.fn();
    const throttled = createThrottledNotifier(notify, 250);
    throttled();
    expect(notify).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 20; i += 1) throttled();
    expect(notify).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(250);
    expect(notify).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(1_000);
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it("cancel drops a pending trailing call", () => {
    vi.useFakeTimers();
    const notify = vi.fn();
    const throttled = createThrottledNotifier(notify, 250);
    throttled();
    throttled();
    throttled.cancel();
    vi.advanceTimersByTime(500);
    expect(notify).toHaveBeenCalledTimes(1);
  });
});

/** A CDP session double: records sends, lets the test paint frames. */
function fakeCdp() {
  const sent: Array<{ method: string; params?: Record<string, unknown> }> = [];
  let handler: ((event: unknown) => void) | undefined;
  const session = {
    send: vi.fn(async (method: string, params?: Record<string, unknown>) => {
      sent.push({ method, ...(params ? { params } : {}) });
      return {};
    }),
    on: vi.fn((_event: string, listener: (event: unknown) => void) => {
      handler = listener;
    }),
    off: vi.fn(),
    detach: vi.fn(async () => {})
  };
  let nextFrameId = 1;
  const paint = (bytes: Buffer): void =>
    handler?.({
      data: bytes.toString("base64"),
      sessionId: nextFrameId++,
      metadata: { deviceWidth: 900, deviceHeight: 700 }
    });
  const starts = (): Array<Record<string, unknown> | undefined> =>
    sent.filter((entry) => entry.method === "Page.startScreencast").map((entry) => entry.params);
  const acks = (): unknown[] =>
    sent
      .filter((entry) => entry.method === "Page.screencastFrameAck")
      .map((entry) => entry.params?.sessionId);
  return { session: session as unknown as CDPSession, paint, starts, acks };
}

describe("BrowserPaneScreencast refinement", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("streams JPEG while moving, one PNG once still, and JPEG again on motion", async () => {
    vi.useFakeTimers();
    const cdp = fakeCdp();
    const frames: Array<{ mime: string; width: number; height: number }> = [];
    const cast = new BrowserPaneScreencast(cdp.session, (frame) => frames.push(frame));
    await cast.start({ width: 1800, height: 1400 });
    expect(cdp.starts()).toEqual([
      { format: "jpeg", quality: 80, maxWidth: 1800, maxHeight: 1400, everyNthFrame: 1 }
    ]);

    cdp.paint(fakeJpeg(1800, 1400));
    cast.ack();
    await vi.advanceTimersByTimeAsync(BROWSER_PANE_STILL_MS - 10);
    cdp.paint(fakeJpeg(1800, 1400));
    cast.ack();
    expect(cdp.starts()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(BROWSER_PANE_STILL_MS);
    expect(cdp.starts()[1]).toMatchObject({ format: "png", maxWidth: 1800 });

    cdp.paint(fakePng(1800, 1400)); // the refinement the restart paints
    await vi.advanceTimersByTimeAsync(BROWSER_PANE_STILL_MS * 3);
    expect(cdp.starts()).toHaveLength(2);

    cdp.paint(fakePng(1800, 1400)); // a lone change (a caret blink) stays lossless
    await vi.advanceTimersByTimeAsync(0);
    expect(cdp.starts()).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(BROWSER_PANE_STILL_MS / 3);
    cdp.paint(fakePng(1800, 1400)); // the next change follows at once: motion
    await vi.advanceTimersByTimeAsync(0);
    expect(cdp.starts()[2]).toMatchObject({ format: "jpeg" });
    expect(frames.map((f) => f.mime)).toEqual([
      "image/jpeg",
      "image/jpeg",
      "image/png",
      "image/png",
      "image/png"
    ]);
    expect(frames[0]).toMatchObject({ width: 900, height: 700 });
  });

  it("refines a still page only once its last frame was read", async () => {
    vi.useFakeTimers();
    const cdp = fakeCdp();
    const cast = new BrowserPaneScreencast(cdp.session, () => undefined);
    await cast.start({ width: 900, height: 700 });
    cdp.paint(fakeJpeg(900, 700));
    await vi.advanceTimersByTimeAsync(BROWSER_PANE_STILL_MS * 4);
    expect(cdp.starts()).toHaveLength(1); // nobody reads: no restart, no new frames
    cast.ack();
    await vi.advanceTimersByTimeAsync(0);
    expect(cdp.starts()[1]).toMatchObject({ format: "png" });
    await cast.stop();
  });

  it("does not refine after stop", async () => {
    vi.useFakeTimers();
    const cdp = fakeCdp();
    const cast = new BrowserPaneScreencast(cdp.session, () => undefined);
    await cast.start({ width: 900, height: 700 });
    cdp.paint(fakeJpeg(900, 700));
    await cast.stop();
    await vi.advanceTimersByTimeAsync(BROWSER_PANE_STILL_MS * 2);
    expect(cdp.starts()).toHaveLength(1);
  });
});

describe("BrowserPaneScreencast pacing", () => {
  it("lets Chromium paint the next frame only once a client read the last", async () => {
    const cdp = fakeCdp();
    const cast = new BrowserPaneScreencast(cdp.session, () => undefined);
    await cast.start({ width: 900, height: 700 });
    cdp.paint(fakeJpeg(900, 700));
    cdp.paint(fakeJpeg(900, 700));
    expect(cdp.acks()).toEqual([]);
    cast.ack(); // the client read the latest; both deliveries are released
    expect(cdp.acks()).toEqual([1, 2]);
    cast.ack();
    expect(cdp.acks()).toEqual([1, 2]);
    await cast.stop();
  });

  it("forgets unread frames on a restart and acks frames that arrive stopped", async () => {
    const cdp = fakeCdp();
    const cast = new BrowserPaneScreencast(cdp.session, () => undefined);
    await cast.start({ width: 900, height: 700 });
    cdp.paint(fakeJpeg(900, 700));
    await cast.stop();
    await cast.start({ width: 900, height: 700 }); // a start resets Chromium's frames in flight
    cast.ack();
    expect(cdp.acks()).toEqual([]);
    await cast.stop();
    cdp.paint(fakeJpeg(900, 700)); // in flight from before the stop
    expect(cdp.acks()).toEqual([2]);
  });

  it("keeps running for the same bound and restarts for a new one", async () => {
    const cdp = fakeCdp();
    const cast = new BrowserPaneScreencast(cdp.session, () => undefined);
    await cast.start({ width: 8_000, height: 8_000 });
    await cast.start({ width: 8_000, height: 8_000 });
    expect(cdp.starts()).toHaveLength(1);
    await cast.start({ width: 4_000, height: 4_000 });
    expect(cdp.starts()).toHaveLength(2);
    await cast.stop();
  });
});
