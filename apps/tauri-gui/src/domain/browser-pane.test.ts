import { describe, expect, it } from "vitest";
import {
  INITIAL_BROWSER_REVEAL,
  observeBrowserReveal,
  fitTopAligned,
  browserTabTitle,
  describeBrowserEmulation,
  inputViewport,
  readBrowserFrame,
  readBrowserPane,
  showsLaunchpad,
  clampedViewportPoint,
  toViewportPoint,
  wheelDelta
} from "./browser-pane.js";
import { frameBody } from "../test/fixtures/browser-frame.js";

describe("browser pane readers", () => {
  it("decodes the state scalar tolerantly", () => {
    expect(
      readBrowserPane({
        url: "https://example.com",
        title: "Example",
        loading: true,
        canGoBack: true,
        viewport: { width: 800, height: 600 },
        lastAction: { actor: "agent", label: "Clicked “Sign in”", at: 10 }
      })
    ).toEqual({
      url: "https://example.com",
      title: "Example",
      loading: true,
      canGoBack: true,
      canGoForward: false,
      viewport: { width: 800, height: 600 },
      emulation: null,
      tabs: [],
      picking: false,
      revealSeq: 0,
      cookieImport: null,
      prompt: null,
      certificate: null,
      agentActing: false,
      zoom: 1,
      loadError: null,
      downloads: [],
      lastAction: { actor: "agent", label: "Clicked “Sign in”", at: 10 }
    });
    // A field of the retired pane canvas (device) is ignored.
    expect(readBrowserPane({ url: "x", device: "phone" })).not.toHaveProperty("device");
    expect(readBrowserPane(null)).toBeNull();
    expect(readBrowserPane({ url: "https://example.com", picking: true })?.picking).toBe(true);
    expect(readBrowserPane({ url: "x", cookieImport: "offer" })?.cookieImport).toBe("offer");
    expect(readBrowserPane({ url: "x", cookieImport: "later" })?.cookieImport).toBeNull();
  });

  it("reads the emulation status of a tab shown as another device or scheme", () => {
    expect(
      readBrowserPane({
        url: "x",
        viewport: { width: 375, height: 812 },
        emulation: { device: "mobile", width: 375, height: 812, colorScheme: "dark" }
      })?.emulation
    ).toEqual({ device: "mobile", width: 375, height: 812, colorScheme: "dark" });
    expect(readBrowserPane({ url: "x", emulation: { colorScheme: "light" } })?.emulation).toEqual({
      device: null,
      width: 0,
      height: 0,
      colorScheme: "light"
    });
    expect(readBrowserPane({ url: "x", emulation: { device: "watch" } })?.emulation).toBeNull();
    expect(readBrowserPane({ url: "x" })?.emulation).toBeNull();
  });

  it("describes an emulation the way the indicator reads", () => {
    expect(
      describeBrowserEmulation({ device: "mobile", width: 375, height: 812, colorScheme: "dark" })
    ).toBe("Mobile · 375×812 · Dark");
    expect(
      describeBrowserEmulation({ device: "custom", width: 500, height: 420, colorScheme: null })
    ).toBe("500×420");
    expect(
      describeBrowserEmulation({ device: null, width: 0, height: 0, colorScheme: "light" })
    ).toBe("Light");
  });

  it("reads a certificate warning and treats an unknown kind as other", () => {
    const warned = readBrowserPane({
      url: "about:blank",
      certificate: {
        url: "https://192.168.1.1/",
        host: "192.168.1.1",
        kind: "untrusted",
        code: "ERR_CERT_AUTHORITY_INVALID",
        canProceed: true
      }
    });
    expect(warned?.certificate).toEqual({
      host: "192.168.1.1",
      kind: "untrusted",
      code: "ERR_CERT_AUTHORITY_INVALID",
      canProceed: true
    });
    const odd = readBrowserPane({ url: "x", certificate: { host: "h", kind: "later" } });
    expect(odd?.certificate).toEqual({ host: "h", kind: "other", code: "", canProceed: false });
    expect(
      readBrowserPane({ url: "x", certificate: { kind: "untrusted" } })?.certificate
    ).toBeNull();
  });

  it("reads the tabs and names untitled ones", () => {
    const pane = readBrowserPane({
      url: "https://a.example/x",
      tabs: [
        { id: "tab-1", title: "A", url: "https://a.example/x", active: true },
        { id: "tab-2", title: "", url: "https://b.example/", active: false },
        { id: "tab-3", title: "", url: "about:blank" },
        { title: "no id" }
      ]
    });
    expect(pane?.tabs.map((tab) => tab.id)).toEqual(["tab-1", "tab-2", "tab-3"]);
    expect(pane?.tabs.map(browserTabTitle)).toEqual(["A", "b.example", "New tab"]);
    expect(pane?.tabs.filter((tab) => tab.active).map((tab) => tab.id)).toEqual(["tab-1"]);
  });

  it("hands over the pane state of an answer that carries no new frame", () => {
    const read = readBrowserFrame(
      frameBody({ frame: null, state: { url: "https://a.example/", agentActing: true } }, [])
    );
    expect(read?.frame).toBeNull();
    expect(readBrowserPane(read?.state)).toMatchObject({
      url: "https://a.example/",
      agentActing: true
    });
  });

  it("decodes the binary frame body and admits only real JPEG / PNG bytes", () => {
    const jpeg = [0xff, 0xd8, 0xff, 0xe0, 1, 2];
    const read = readBrowserFrame(
      frameBody({ frame: { seq: 2, mime: "image/jpeg", width: 10, height: 5 }, state: null }, jpeg)
    );
    const frame = read?.frame;
    expect(frame).toMatchObject({ seq: 2, mime: "image/jpeg", width: 10, height: 5 });
    expect(Array.from(frame?.image ?? [])).toEqual(jpeg);
    // The bytes must be what the head claims: never markup behind an image mime.
    expect(
      readBrowserFrame(
        frameBody({ frame: { seq: 2, mime: "image/jpeg" }, state: null }, [
          ...new TextEncoder().encode("<script>")
        ])
      )
    ).toMatchObject({ frame: null });
    expect(
      readBrowserFrame(frameBody({ frame: { seq: 2, mime: "text/html" }, state: null }, jpeg))
    ).toMatchObject({ frame: null });
    expect(readBrowserFrame(frameBody({ frame: null, state: null }, []))).toEqual({
      frame: null,
      state: null
    });
    expect(readBrowserFrame(new Uint8Array([0, 0, 0, 40, 1]).buffer)).toBeNull();
    expect(readBrowserFrame(null)).toBeNull();
  });
});

describe("coordinate mapping", () => {
  it("fits the frame top-aligned and centered", () => {
    expect(fitTopAligned(1000, 1000, 800, 400)).toEqual({
      left: 0,
      top: 0,
      width: 1000,
      height: 500
    });
    expect(fitTopAligned(1000, 400, 800, 400)).toEqual({
      left: 100,
      top: 0,
      width: 800,
      height: 400
    });
  });

  it("maps box points to viewport CSS pixels", () => {
    const image = fitTopAligned(1000, 400, 800, 400); // left 100, 800×400 shown
    expect(toViewportPoint(500, 200, image, { width: 1600, height: 800 })).toEqual({
      x: 800,
      y: 400
    });
    expect(toViewportPoint(50, 200, image, { width: 1600, height: 800 })).toBeNull();
  });

  it("letterboxes an emulated phone inside a wider pane and lands clicks in its CSS px", () => {
    const pane = readBrowserPane({
      url: "x",
      viewport: { width: 375, height: 812 },
      emulation: { device: "mobile", width: 375, height: 812 }
    });
    const frame = { seq: 3, src: "blob:x", width: 375, height: 812 };
    const viewport = inputViewport(pane, frame);
    expect(viewport).toEqual({ width: 375, height: 812 });
    // The pane is 900×700: the 375×812 frame scales to 323×700 and sits centered.
    const image = fitTopAligned(900, 700, viewport.width, viewport.height);
    expect(image.height).toBeCloseTo(700, 5);
    expect(image.left).toBeCloseTo((900 - image.width) / 2, 5);
    expect(toViewportPoint(460, 350, image, viewport)).toEqual({ x: 199, y: 406 });
    expect(toViewportPoint(image.left + 1, 0, image, viewport)).toEqual({ x: 1, y: 0 });
    expect(toViewportPoint(image.left - 5, 100, image, viewport)).toBeNull();
    expect(toViewportPoint(image.left + image.width + 5, 100, image, viewport)).toBeNull();
  });

  it("maps through the frame being shown when the pane scalar lags behind it", () => {
    const pane = readBrowserPane({ url: "x", viewport: { width: 900, height: 700 } });
    const frame = { seq: 4, src: "blob:y", width: 375, height: 812 };
    expect(inputViewport(pane, frame)).toEqual({ width: 375, height: 812 });
    expect(inputViewport(pane, null)).toEqual({ width: 900, height: 700 });
    expect(inputViewport(pane, { ...frame, width: 0 })).toEqual({ width: 900, height: 700 });
    expect(inputViewport(null, null)).toEqual({ width: 0, height: 0 });
  });

  it("normalizes wheel deltas (down = positive) into page pixels", () => {
    expect(wheelDelta(0, 10, 0, 2, 800)).toEqual({ deltaX: 0, deltaY: 20 });
    expect(wheelDelta(0, -3, 1, 1, 800)).toEqual({ deltaX: 0, deltaY: -48 });
    expect(wheelDelta(0, 1, 2, 1, 800)).toEqual({ deltaX: 0, deltaY: 800 });
  });
});

describe("pane extras", () => {
  it("reads zoom, agent activity, load error, downloads and crashed tabs", () => {
    const pane = readBrowserPane({
      url: "u",
      zoom: 1.25,
      agentActing: true,
      loadError: { url: "https://x.test/", message: "unreachable", code: "ERR_NAME_NOT_RESOLVED" },
      downloads: [
        { id: "d1", name: "a.pdf", state: "done", bytes: 2048, path: "/tmp/a.pdf" },
        { id: "d2", name: "b.zip", state: "failed", error: "disk full" },
        { id: 3 }
      ],
      tabs: [{ id: "t", crashed: true, active: true }]
    });
    expect(pane).toMatchObject({ zoom: 1.25, agentActing: true });
    expect(pane?.loadError).toEqual({
      url: "https://x.test/",
      message: "unreachable",
      code: "ERR_NAME_NOT_RESOLVED"
    });
    expect(pane?.downloads.map((d) => [d.id, d.state, d.path, d.error])).toEqual([
      ["d1", "done", "/tmp/a.pdf", null],
      ["d2", "failed", null, "disk full"]
    ]);
    expect(pane?.tabs[0]?.crashed).toBe(true);
    expect(readBrowserPane({ url: "u" })).toMatchObject({
      zoom: 1,
      agentActing: false,
      downloads: []
    });
  });

  it("clamps a drag that left the image onto its edge", () => {
    const image = { left: 10, top: 0, width: 200, height: 100 };
    const viewport = { width: 400, height: 200 };
    expect(clampedViewportPoint(500, -20, image, viewport)).toEqual({ x: 400, y: 0 });
    expect(clampedViewportPoint(60, 50, image, viewport)).toEqual({ x: 100, y: 100 });
  });

  it("scales wheel deltas through the frame, so emulation and zoom keep them in page px", () => {
    // A zoomed page reports a smaller CSS viewport than the pane; the same ratio maps the wheel.
    const fitted = fitTopAligned(600, 400, 300, 200);
    const scale = 300 / fitted.width;
    expect(wheelDelta(0, 120, 0, scale, 200)).toEqual({ deltaX: 0, deltaY: 60 });
  });
});

describe("observeBrowserReveal", () => {
  it("opens once per rise and never reopens an old reveal", () => {
    let memory = INITIAL_BROWSER_REVEAL;
    const step = (sessionId: string | null, seq: number): boolean => {
      const next = observeBrowserReveal(memory, sessionId, seq);
      memory = next.memory;
      return next.open;
    };
    expect(step("s1", 0)).toBe(false);
    expect(step("s1", 1)).toBe(true);
    expect(step("s1", 1)).toBe(false);
    expect(step("s2", 4)).toBe(false);
    expect(step("s1", 2)).toBe(true);
    expect(step(null, 9)).toBe(false);
  });
});

describe("agent intent and drive state", () => {
  it("decodes the intent, tab and drive flag, and drops malformed ones", () => {
    const pane = readBrowserPane({
      url: "u",
      agentTabId: "t1",
      userDriving: true,
      agentIntent: {
        seq: 4,
        verb: "drag",
        rect: { x: 10, y: 20, width: 30, height: 8 },
        to: { x: 100, y: 120 },
        step: { index: 2, total: 5 },
        ageMs: 40,
        tabId: "t1"
      }
    });
    expect(pane?.agentTabId).toBe("t1");
    expect(pane?.userDriving).toBe(true);
    expect(pane?.agentIntent).toEqual({
      seq: 4,
      verb: "drag",
      rect: { x: 10, y: 20, width: 30, height: 8 },
      to: { x: 100, y: 120, width: 0, height: 0 },
      step: { index: 2, total: 5 },
      ageMs: 40,
      tabId: "t1"
    });
    const bad = readBrowserPane({
      url: "u",
      agentIntent: { seq: 1, verb: "teleport", rect: { x: 1, y: 1 } }
    });
    expect(bad?.agentIntent).toBeUndefined();
    expect(readBrowserPane({ url: "u" })?.userDriving).toBeUndefined();
    const stepless = readBrowserPane({
      url: "u",
      agentIntent: { seq: 1, verb: "click", rect: { x: 1, y: 2 }, step: { index: 3, total: 2 } }
    });
    expect(stepless?.agentIntent?.step).toBeUndefined();
  });
});

describe("showsLaunchpad", () => {
  it("shows the launchpad without a page and in a blank tab that is not loading", () => {
    const blank = readBrowserPane({ url: "about:blank", title: "", loading: false });
    const loadingBlank = readBrowserPane({ url: "about:blank", title: "", loading: true });
    const page = readBrowserPane({ url: "https://example.com/", title: "Example", loading: false });
    expect(showsLaunchpad(null)).toBe(true);
    expect(showsLaunchpad(blank)).toBe(true);
    expect(showsLaunchpad(loadingBlank)).toBe(false);
    expect(showsLaunchpad(page)).toBe(false);
  });
});
