import { existsSync, readdirSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import type { RawPageCapture } from "../../design/design-website-page-script.js";
import { sessionTaskStateDir } from "../../agent/workplan/store.js";
import {
  BASELINES_MAX,
  BrowserPaneBaselines,
  baselineKey,
  type Baseline
} from "./browser-pane-baselines.js";

const style = { title: "Orchard Ledger" } as RawPageCapture;

function baseline(url: string, at: number, device: Baseline["device"] = "desktop"): Baseline {
  return {
    key: baselineKey(url, device)!,
    url,
    title: "Orchard Ledger",
    device,
    viewport: { width: 1280, height: 800 },
    style,
    png: Buffer.from(`png-${at}`),
    at
  };
}

describe("baselineKey", () => {
  it("is origin + path + device; query and fragment make no other page", () => {
    expect(baselineKey("http://localhost:5173/orders?tab=2#top", "desktop")).toBe(
      baselineKey("http://localhost:5173/orders", "desktop")
    );
    expect(baselineKey("http://localhost:5173/orders", "mobile")).not.toBe(
      baselineKey("http://localhost:5173/orders", "desktop")
    );
    expect(baselineKey("http://localhost:5173/orders", "desktop")).not.toBe(
      baselineKey("http://localhost:5173/cart", "desktop")
    );
    expect(baselineKey("http://localhost:5173/a", "desktop")).not.toBe(
      baselineKey("http://localhost:5174/a", "desktop")
    );
  });

  it("has none for a page that is no web or file address", () => {
    expect(baselineKey("about:blank", "desktop")).toBeNull();
    expect(baselineKey("not a url", "desktop")).toBeNull();
  });
});

describe("BrowserPaneBaselines", () => {
  const open = () => {
    const root = makeTempDirSync("baselines-");
    return { root, store: new BrowserPaneBaselines(root, "chat-a") };
  };

  it("keeps a baseline per chat folder and loads it back with measurements and picture", () => {
    const { root, store } = open();
    const saved = baseline("http://localhost:5173/orders", 10);
    store.save(saved);
    const loaded = store.load(saved.key);
    expect(loaded?.png.toString()).toBe("png-10");
    expect(loaded?.style).toEqual(style);
    expect(store.peek(saved.key)).toMatchObject({ at: 10, device: "desktop" });
    expect(new BrowserPaneBaselines(root, "chat-b").peek(saved.key)).toBeNull();
    expect(existsSync(path.join(sessionTaskStateDir(root, "chat-a"), "browser-baselines"))).toBe(
      true
    );
  });

  it("lets the newest capture of a page win and keeps one per device", () => {
    const { store } = open();
    store.save(baseline("http://localhost:5173/orders", 10));
    store.save(baseline("http://localhost:5173/orders?x=1", 20));
    store.save(baseline("http://localhost:5173/orders", 15, "mobile"));
    expect(store.list().map((entry) => [entry.device, entry.at])).toEqual([
      ["desktop", 20],
      ["mobile", 15]
    ]);
    expect(
      store.load(baselineKey("http://localhost:5173/orders", "desktop")!)?.png.toString()
    ).toBe("png-20");
  });

  it("stays bounded: the oldest go, with their files", () => {
    const { root, store } = open();
    for (let page = 0; page < BASELINES_MAX + 4; page++) {
      store.save(baseline(`http://localhost:5173/p${page}`, page + 1));
    }
    expect(store.list()).toHaveLength(BASELINES_MAX);
    expect(store.peek(baselineKey("http://localhost:5173/p0", "desktop")!)).toBeNull();
    const dir = path.join(sessionTaskStateDir(root, "chat-a"), "browser-baselines");
    expect(readdirSync(dir).filter((name) => name.endsWith(".png"))).toHaveLength(BASELINES_MAX);
  });

  it("answers nothing for a missing or damaged baseline and never follows a link", () => {
    const { root, store } = open();
    const saved = baseline("http://localhost:5173/orders", 10);
    expect(store.load(saved.key)).toBeNull();
    store.save(saved);
    const dir = path.join(sessionTaskStateDir(root, "chat-a"), "browser-baselines");
    const picture = readdirSync(dir).find((name) => name.endsWith(".png"))!;
    unlinkSync(path.join(dir, picture));
    expect(store.load(saved.key)).toBeNull();
    const secret = path.join(root, "secret.txt");
    writeFileSync(secret, "not a picture");
    symlinkSync(secret, path.join(dir, picture));
    expect(store.load(saved.key)).toBeNull();
  });
});
