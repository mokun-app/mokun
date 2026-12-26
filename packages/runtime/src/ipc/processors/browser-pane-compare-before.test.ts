import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import type {
  RawPageCapture,
  RawStyleSample
} from "../../tools/browser-verify/website-page-script.js";
import {
  BrowserPaneBaselines,
  baselineKey
} from "../../tools/browser-pane/browser-pane-baselines.js";
import type { PaneCapture } from "../../tools/browser-pane/browser-pane-capture.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { beforeAfterAnswer, compareBeforeWithNow } from "./browser-pane-compare-before.js";

const sample = (over: Partial<RawStyleSample>): RawStyleSample => ({
  tag: "button",
  color: "#ffffff",
  backgroundColor: "#0e7490",
  borderColor: null,
  borderRadius: "6px",
  fontFamily: '"Inter", sans-serif',
  fontSize: "14px",
  fontWeight: "600",
  lineHeight: "20px",
  letterSpacing: "normal",
  paddingBlock: "8px",
  paddingInline: "16px",
  boxShadow: "none",
  textTransform: "none",
  textDecoration: "none",
  ...over
});

const page = (button: Partial<RawStyleSample> = {}): RawPageCapture => ({
  title: "Orders",
  lang: "en",
  description: "",
  themeColor: null,
  ogImage: null,
  ogSiteName: null,
  documentHeight: 900,
  pageBackground: { value: "#ffffff", source: "body" },
  roles: { button: [sample(button)] },
  backgrounds: { "#ffffff": 800 },
  texts: { "#222222": 500 },
  borders: {},
  radii: { "6px": 4 },
  spacing: { "16": 10 },
  shadows: {},
  families: { Inter: 500 },
  sizes: { "14px|600": 120 },
  fontFaces: [],
  customProperties: { light: {}, dark: {} },
  stylesheets: [],
  inlineStyleBytes: 0,
  icons: [],
  logos: []
});

const URL_NOW = "http://localhost:5173/orders";

const capture = (style: RawPageCapture, png: string): PaneCapture => ({
  url: URL_NOW,
  title: "Orders",
  device: "desktop",
  viewport: { width: 1280, height: 800 },
  style,
  png: Buffer.from(png)
});

function setup() {
  const root = makeTempDirSync("compare-before-");
  const deps = {
    store: { getState: () => ({ sessionId: "chat-a" }) },
    agentController: { workspaceRoot: root }
  } as unknown as IpcServerDeps;
  const store = new BrowserPaneBaselines(root, "chat-a");
  const before = capture(page(), "before");
  store.save({
    key: baselineKey(URL_NOW, "desktop")!,
    url: before.url,
    title: before.title,
    device: before.device,
    viewport: before.viewport,
    style: before.style,
    png: before.png,
    at: 42
  });
  return { deps, store };
}

const paneShowing = (now: PaneCapture | null) => ({
  tools: { capturePage: async () => now }
});

describe("beforeAfterAnswer", () => {
  it("shapes the differences like the Canvas compare, before on the mockup side", () => {
    const { store } = setup();
    const before = store.load(baselineKey(URL_NOW, "desktop")!)!;
    const answer = beforeAfterAnswer(before, capture(page({ backgroundColor: "#2563eb" }), "now"));
    expect(answer).toMatchObject({
      success: true,
      identical: false,
      appUrl: URL_NOW,
      beforeAt: 42,
      device: "desktop",
      mockupPngBase64: Buffer.from("before").toString("base64"),
      appPngBase64: Buffer.from("now").toString("base64")
    });
    const color = answer.differences?.find((d) => d.property === "backgroundColor");
    expect(color).toMatchObject({ subject: "button", app: "#2563eb" });
    expect(color?.mockup).toContain("0e7490");
  });

  it("is identical for the same page", () => {
    const { store } = setup();
    const before = store.load(baselineKey(URL_NOW, "desktop")!)!;
    expect(beforeAfterAnswer(before, capture(page(), "now"))).toMatchObject({
      success: true,
      identical: true,
      differences: [],
      omitted: 0
    });
  });
});

describe("compareBeforeWithNow", () => {
  it("compares the stored before with the page now", async () => {
    const { deps } = setup();
    const answer = await compareBeforeWithNow(
      deps,
      paneShowing(capture(page({ fontSize: "16px" }), "now")),
      false
    );
    expect(answer).toMatchObject({ success: true, identical: false });
  });

  it("says why it cannot: nothing kept for this page or device, no page, a remote caller", async () => {
    const { deps } = setup();
    const mobile = { ...capture(page(), "now"), device: "mobile" as const };
    expect(await compareBeforeWithNow(deps, paneShowing(mobile), false)).toMatchObject({
      success: false,
      code: "no_baseline"
    });
    const elsewhere = { ...capture(page(), "now"), url: "http://localhost:5173/cart" };
    expect(await compareBeforeWithNow(deps, paneShowing(elsewhere), false)).toMatchObject({
      code: "no_baseline"
    });
    expect(await compareBeforeWithNow(deps, paneShowing(null), false)).toMatchObject({
      code: "no_page"
    });
    expect(
      await compareBeforeWithNow(deps, paneShowing(capture(page(), "now")), true)
    ).toMatchObject({ success: false, code: "local_only" });
  });

  it("types a failed capture instead of throwing", async () => {
    const { deps } = setup();
    const pane = {
      tools: {
        capturePage: async (): Promise<PaneCapture | null> => {
          throw new Error("renderer gone");
        }
      }
    };
    expect(await compareBeforeWithNow(deps, pane, false)).toMatchObject({
      success: false,
      code: "compare_failed"
    });
  });
});
