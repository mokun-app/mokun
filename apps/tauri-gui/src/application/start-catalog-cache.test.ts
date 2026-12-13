import { describe, expect, it } from "vitest";
import { cacheStartCatalog, readStartCatalog } from "./start-catalog-cache.js";
import type { StorageLike } from "./storage.js";

function memoryStorage(): StorageLike {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key)
  };
}

describe("start catalog cache", () => {
  it("gives the Code start view the model names it was shown with", () => {
    const storage = memoryStorage();
    cacheStartCatalog(
      {
        modelOptions: [
          {
            provider: "acme",
            model: "acme-swift-2",
            providerLabel: "Acme Cloud",
            displayName: "Acme Swift 2",
            contextTokens: 128_000,
            hosting: "hosted",
            loaded: true,
            paused: "needsKey"
          }
        ],
        activeModel: "acme-swift-2",
        activeProvider: "acme"
      },
      storage
    );
    expect(readStartCatalog(storage)?.modelOptions).toEqual([
      {
        provider: "acme",
        model: "acme-swift-2",
        providerLabel: "Acme Cloud",
        displayName: "Acme Swift 2",
        contextTokens: 128_000,
        hosting: "hosted"
      }
    ]);
  });

  it("drops entries that are not models and reads nothing from a broken store", () => {
    const storage = memoryStorage();
    storage.setItem(
      "mokun.startCatalog",
      JSON.stringify({ modelOptions: [{ provider: "acme" }, "x", { provider: "a", model: "m" }] })
    );
    expect(readStartCatalog(storage)?.modelOptions).toEqual([{ provider: "a", model: "m" }]);
    storage.setItem("mokun.startCatalog", "not json");
    expect(readStartCatalog(storage)).toBeNull();
  });
});
