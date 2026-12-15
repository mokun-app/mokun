import { EventEmitter } from "node:events";
import type { Page } from "playwright";
import { describe, expect, it, vi } from "vitest";

import { navigateToEnd } from "./browser-pane-settle.js";

function fakePage() {
  const events = new EventEmitter();
  const main = { url: () => "chrome-error://chromewebdata/" };
  const child = { url: () => "chrome-error://chromewebdata/" };
  const page = Object.assign(events, { mainFrame: () => main }) as unknown as Page;
  return { page, events, main, child };
}

const refused = () => new Error("page.goto: net::ERR_CONNECTION_REFUSED at http://127.0.0.1:4100/");
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("navigateToEnd", () => {
  it("passes a failed load on only when its error page is there", async () => {
    const { page, events, main, child } = fakePage();
    const settled = vi.fn();
    const failed = navigateToEnd(page, () => Promise.reject(refused())).catch(settled);
    await tick();
    events.emit("framenavigated", child);
    await tick();
    expect(settled).not.toHaveBeenCalled();
    events.emit("framenavigated", main);
    await failed;
    expect(settled).toHaveBeenCalledWith(refused());
    expect(events.listenerCount("framenavigated")).toBe(0);
  });

  it("does not wait when the error page came first", async () => {
    const { page, events, main } = fakePage();
    const navigate = async () => {
      events.emit("framenavigated", main);
      throw refused();
    };
    await expect(navigateToEnd(page, navigate)).rejects.toThrow("ERR_CONNECTION_REFUSED");
  });

  it("passes a cancelled load and any other failure straight through", async () => {
    const { page } = fakePage();
    for (const message of ["page.goto: net::ERR_ABORTED", "page.goto: Timeout 100ms exceeded."]) {
      await expect(navigateToEnd(page, () => Promise.reject(new Error(message)))).rejects.toThrow(
        message
      );
    }
  });

  it("returns what the navigation returned", async () => {
    const { page, events } = fakePage();
    await expect(navigateToEnd(page, async () => "loaded")).resolves.toBe("loaded");
    expect(events.listenerCount("framenavigated")).toBe(0);
  });
});
