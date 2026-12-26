import { describe, expect, it } from "vitest";

import { designPreviewSender } from "./agent-boot.js";

type FakeWindow = Parameters<typeof designPreviewSender>[0];

function frame(init: Record<string, unknown>): FakeWindow {
  return init as unknown as FakeWindow;
}

describe("designPreviewSender", () => {
  const handler = { postMessage: () => undefined };

  it("answers from the Mac web view's top frame only", () => {
    const top = frame({ webkit: { messageHandlers: { mokunDesignPreview: handler } } });
    Object.assign(top, { top, parent: top });
    expect(designPreviewSender(top)).not.toBeNull();

    const nested = frame({ webkit: { messageHandlers: { mokunDesignPreview: handler } } });
    Object.assign(nested, { top, parent: top });
    expect(designPreviewSender(nested)).toBeNull();
  });

  it("answers from the Tauri iframe directly inside the app only", () => {
    const app = frame({});
    Object.assign(app, { top: app, parent: app });
    const page = frame({ postMessage: () => undefined });
    Object.assign(page, { top: app, parent: app });
    expect(designPreviewSender(page)).not.toBeNull();

    const embedded = frame({});
    Object.assign(embedded, { top: app, parent: page });
    expect(designPreviewSender(embedded)).toBeNull();
  });

  it("stays silent in a page opened on its own", () => {
    const alone = frame({});
    Object.assign(alone, { top: alone, parent: alone });
    expect(designPreviewSender(alone)).toBeNull();
  });
});
