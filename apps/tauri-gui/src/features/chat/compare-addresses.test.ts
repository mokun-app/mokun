import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runtimeCompareAddresses, type AskRecentPages } from "./compare-addresses.js";

const KEY = "mokun.compareAddresses./work/shop";
const page = (url: string) => ({ url, title: "", at: 1 });

const storage = new Map<string, string>();
const localStorage = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => void storage.set(key, value),
  removeItem: (key: string) => void storage.delete(key)
};

beforeEach(() => vi.stubGlobal("localStorage", localStorage));
afterEach(() => {
  storage.clear();
  vi.unstubAllGlobals();
});

describe("runtimeCompareAddresses", () => {
  it("reads the runtime's recent pages", async () => {
    const ask: AskRecentPages = vi.fn(async () => ({
      persisted: true,
      pages: [page("http://localhost:5173/"), page("http://localhost:3000/")]
    }));
    const addresses = runtimeCompareAddresses(ask, "/work/shop");
    expect(await addresses.read()).toEqual(["http://localhost:5173/", "http://localhost:3000/"]);
    expect(ask).toHaveBeenCalledWith({ limit: 5 });
  });

  it("hands an earlier local list to the runtime once, oldest first, then drops it", async () => {
    localStorage.setItem(KEY, JSON.stringify(["http://localhost:5173/", "http://localhost:3000/"]));
    const ask = vi.fn<AskRecentPages>(async () => ({ persisted: true, pages: [] }));
    const addresses = runtimeCompareAddresses(ask, "/work/shop");
    await addresses.read();
    expect(ask).toHaveBeenCalledWith({
      limit: 5,
      add: [{ url: "http://localhost:3000/" }, { url: "http://localhost:5173/" }]
    });
    expect(localStorage.getItem(KEY)).toBeNull();
    await addresses.read();
    expect(ask).toHaveBeenLastCalledWith({ limit: 5 });
  });

  it("keeps the local list while the runtime is out of reach", async () => {
    localStorage.setItem(KEY, JSON.stringify(["http://localhost:5173/"]));
    const addresses = runtimeCompareAddresses(async () => null, "/work/shop");
    expect(await addresses.read()).toEqual(["http://localhost:5173/"]);
    expect(localStorage.getItem(KEY)).not.toBeNull();
  });

  it("appends a compared address and falls back to a local order when refused", async () => {
    const ask = vi.fn<AskRecentPages>(async () => ({
      persisted: true,
      pages: [page("http://localhost:5173/pricing")]
    }));
    expect(
      await runtimeCompareAddresses(ask, null).remember(" http://localhost:5173/pricing ", [])
    ).toEqual(["http://localhost:5173/pricing"]);
    expect(ask).toHaveBeenCalledWith({ limit: 5, add: [{ url: "http://localhost:5173/pricing" }] });
    expect(await runtimeCompareAddresses(async () => null, null).remember("b", ["a"])).toEqual([
      "b",
      "a"
    ]);
  });
});
