import { describe, expect, it, vi } from "vitest";
import { BrowserPaneDrive } from "../../tools/browser-pane/browser-pane-drive.js";
import type { BrowserPaneHost } from "../../tools/browser-pane/browser-pane-host.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import {
  userDrive,
  userFindInPage,
  userPickArea,
  userStop,
  userSuggest,
  userZoom
} from "./browser-pane-user-ipc.js";

function hostWith(tools: Record<string, unknown>): BrowserPaneHost {
  return { tools } as unknown as BrowserPaneHost;
}

describe("browser pane user controls over IPC", () => {
  it("answers a stop with success or the reason", async () => {
    expect(await userStop(hostWith({ stop: async () => ({ ok: true }) }))).toEqual({
      success: true
    });
    expect(
      await userStop(hostWith({ stop: async () => ({ ok: false, error: "no page" }) }))
    ).toEqual({
      success: false,
      error: "no page"
    });
  });

  it("finds with a known direction only and answers the hit count", async () => {
    const findInPage = vi.fn(async () => ({ count: 3, current: 2 }));
    const host = hostWith({ findInPage });
    expect(await userFindInPage(host, { query: "cart", direction: "next" })).toEqual({
      success: true,
      count: 3,
      current: 2
    });
    expect(findInPage).toHaveBeenCalledWith("cart", "next");
    expect(await userFindInPage(host, { query: "cart", direction: "sideways" })).toEqual({
      success: false,
      count: 0,
      current: 0
    });
    expect(await userFindInPage(host, { direction: "clear" })).toMatchObject({ success: false });
  });

  it("zooms by a numeric level and refuses anything else", async () => {
    const setZoom = vi.fn(async (level: number) => ({ ok: true, zoom: level }));
    const host = hostWith({ setZoom });
    expect(await userZoom(host, { level: 1.5 })).toEqual({ success: true, zoom: 1.5 });
    expect(await userZoom(host, { level: "1.5" })).toEqual({
      success: false,
      error: "level is required"
    });
  });

  it("suggests for a typed query and for none", () => {
    const suggest = vi.fn(() => [{ url: "https://a.test/", title: "A" }]);
    const host = hostWith({ suggest });
    expect(userSuggest(host, { query: "a.t" })).toEqual({
      success: true,
      suggestions: [{ url: "https://a.test/", title: "A" }]
    });
    userSuggest(host, {});
    expect(suggest).toHaveBeenLastCalledWith("");
  });

  it("admits a marked area as a reference chip and an image", async () => {
    const pickArea = vi.fn(async () => ({
      ok: true,
      area: { x: 1, y: 2, width: 30, height: 40 },
      screenshot: { mime: "image/png", base64: "UE5H", width: 30, height: 40 },
      reference: {
        label: "Area 30×40",
        markdown: "# Area\n",
        reference: { kind: "browser_element", url: "https://a.test/", tag: "area", selector: "r" }
      }
    }));
    const admitReference = vi.fn(async () => ({ id: "ref-1", label: "Area 30×40" }));
    const admit = vi.fn(async () => ({ id: "img-1", label: "Area 30×40.png" }));
    const deps = {
      store: { getState: () => ({ sessionId: "chat-a" }) },
      attachments: { admitReference, admit }
    } as unknown as IpcServerDeps;
    const result = await userPickArea(deps, hostWith({ pickArea }), {
      x: 1,
      y: 2,
      width: 30,
      height: 40
    });
    expect(pickArea).toHaveBeenCalledWith({ x: 1, y: 2, width: 30, height: 40 });
    expect(result).toMatchObject({
      success: true,
      id: "ref-1",
      image: { success: true, id: "img-1" }
    });
    expect(admit).toHaveBeenCalledWith({
      sessionId: "chat-a",
      data: "UE5H",
      filename: "Area 30×40.png",
      origin: "inline"
    });
  });

  it("refuses an area without a rectangle and passes a failed capture on", async () => {
    const deps = {
      store: { getState: () => ({ sessionId: "chat-a" }) },
      attachments: { admitReference: vi.fn(), admit: vi.fn() }
    } as unknown as IpcServerDeps;
    const host = hostWith({ pickArea: async () => ({ ok: false, error: "outside" }) });
    expect(await userPickArea(deps, host, { x: 1, y: 2, width: 3 })).toMatchObject({
      success: false
    });
    expect(await userPickArea(deps, host, { x: 1, y: 2, width: 3, height: 4 })).toEqual({
      success: false,
      error: "outside"
    });
  });
});

describe("browserPaneDrive", () => {
  it("takes and releases the page and answers who drives afterwards", () => {
    const drive = new BrowserPaneDrive(() => undefined);
    const host = { drive } as unknown as BrowserPaneHost;
    expect(userDrive(host, { action: "take" })).toEqual({ success: true, userDriving: true });
    expect(userDrive(host, { action: "take" })).toEqual({ success: true, userDriving: true });
    expect(userDrive(host, { action: "release" })).toEqual({ success: true, userDriving: false });
    expect(userDrive(host, { action: "release" })).toEqual({ success: true, userDriving: false });
  });

  it("refuses an unknown action", () => {
    const host = { drive: new BrowserPaneDrive(() => undefined) } as unknown as BrowserPaneHost;
    expect(userDrive(host, { action: "pause" })).toMatchObject({ success: false });
    expect(userDrive(host, undefined)).toMatchObject({ success: false });
  });
});
