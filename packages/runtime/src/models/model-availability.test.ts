import { describe, expect, it, vi } from "vitest";

import {
  checkModelAvailability,
  listingDecidesAvailability,
  resolveModelAvailability,
  unavailableEnabledModels
} from "./model-availability.js";

function fakeGateway(initial: string[] | undefined, refreshed: string[] | "fail" | "stale") {
  let catalog = initial ? { ids: initial, fetchedAt: 1_000 } : undefined;
  const listModels = vi.fn(async () => {
    if (refreshed === "fail") throw new Error("offline");
    // A failed refresh that silently hands back the old listing.
    if (refreshed === "stale") return (catalog?.ids ?? []).map((id) => ({ id }));
    catalog = { ids: refreshed, fetchedAt: 5_000 };
    return refreshed.map((id) => ({ id }));
  });
  return { gateway: { listModels, knownModelCatalog: () => catalog }, listModels };
}

describe("resolveModelAvailability", () => {
  it("is absent only for an authoritative provider whose listing lacks the exact id", () => {
    const catalog = { ids: ["gpt-5.6", "gpt-5.6-mini"] };
    expect(resolveModelAvailability({ provider: "openai", modelId: "gpt-5.6", catalog })).toBe(
      "available"
    );
    expect(resolveModelAvailability({ provider: "openai", modelId: "gpt-4-old", catalog })).toBe(
      "absent"
    );
    // Exact ids only — a near miss is not "available" by similarity, nor proof of anything else.
    expect(resolveModelAvailability({ provider: "openai", modelId: "gpt-5.6-min", catalog })).toBe(
      "absent"
    );
  });

  it("fails open for local, custom and non-authoritative providers and for empty listings", () => {
    const catalog = { ids: ["only-this"] };
    for (const provider of ["lmstudio", "ollama", "custom", "custom:abc", "anthropic", "azure"]) {
      expect(resolveModelAvailability({ provider, modelId: "other", catalog })).toBe("unknown");
    }
    expect(resolveModelAvailability({ provider: "openai", modelId: "x", catalog: undefined })).toBe(
      "unknown"
    );
    expect(
      resolveModelAvailability({ provider: "openai", modelId: "x", catalog: { ids: [] } })
    ).toBe("unknown");
    expect(resolveModelAvailability({ provider: "openai", modelId: " ", catalog })).toBe("unknown");
  });
});

describe("an authoritative provider's unlisted id forms", () => {
  const catalog = { ids: ["acme/alpha", "acme/beta", "acme/beta:free"] };
  const verdict = (modelId: string) =>
    resolveModelAvailability({ provider: "openrouter", modelId, catalog });

  it("offers a routing variant of a listed id and an id listed as it is", () => {
    expect(verdict("acme/alpha")).toBe("available");
    expect(verdict("acme/alpha:nitro")).toBe("available");
    expect(verdict("acme/alpha:floor")).toBe("available");
    expect(verdict("acme/beta:free")).toBe("available");
  });

  it("does not resolve a variant the provider lists on its own through its base id", () => {
    expect(verdict("acme/alpha:free")).toBe("absent");
    expect(verdict("acme/beta:nitro")).toBe("available");
  });

  it("proves nothing about an account's own passthrough ids", () => {
    expect(verdict("@preset/team-default")).toBe("unknown");
  });

  it("is absent when neither the id nor its base is listed", () => {
    expect(verdict("acme/gone")).toBe("absent");
    expect(verdict("acme/gone:nitro")).toBe("absent");
  });

  it("takes the listing as a set as well as an array", () => {
    expect(
      resolveModelAvailability({
        provider: "openrouter",
        modelId: "acme/alpha:nitro",
        catalog: { ids: new Set(catalog.ids) }
      })
    ).toBe("available");
  });
});

describe("listingDecidesAvailability", () => {
  it("is true only for providers whose listing is authoritative", () => {
    expect(listingDecidesAvailability("openai")).toBe(true);
    expect(listingDecidesAvailability("openrouter")).toBe(true);
    for (const provider of ["lmstudio", "ollama", "anthropic", "azure", "custom", "custom:x", ""]) {
      expect(listingDecidesAvailability(provider)).toBe(false);
    }
  });
});

describe("unavailableEnabledModels", () => {
  const listings: Record<string, ReadonlySet<string>> = {
    openrouter: new Set(["acme/alpha", "acme/beta:free"]),
    openai: new Set(["gpt-5.6"])
  };
  const enabled = [
    { provider: "openrouter", model: "acme/alpha" },
    { provider: "openrouter", model: "acme/alpha:nitro" },
    { provider: "openrouter", model: "acme/alpha:free" },
    { provider: "openrouter", model: "acme/retired:free" },
    { provider: "openrouter", model: "@preset/team-default" },
    { provider: "openai", model: "gpt-4-old" },
    { provider: "lmstudio", model: "anything-local" },
    { provider: "groq", model: "no-evidence-yet" }
  ];
  const listedIds = (provider: string) => listings[provider];

  it("hides what a live listing proves gone and keeps everything else", () => {
    expect(unavailableEnabledModels({ enabled, listedIds })).toEqual([
      { provider: "openrouter", model: "acme/alpha:free" },
      { provider: "openrouter", model: "acme/retired:free" },
      { provider: "openai", model: "gpt-4-old" }
    ]);
  });

  it("keeps the pick a chat is on, even when it is gone", () => {
    const gone = unavailableEnabledModels({
      enabled,
      listedIds,
      keep: { provider: "openrouter", model: "acme/retired:free" }
    });
    expect(gone).not.toContainEqual({ provider: "openrouter", model: "acme/retired:free" });
    expect(gone).toHaveLength(2);
  });

  it("hides nothing without evidence, whatever the provider", () => {
    expect(unavailableEnabledModels({ enabled, listedIds: () => undefined })).toEqual([]);
  });

  it("asks for each provider's listing once", () => {
    const asked: string[] = [];
    unavailableEnabledModels({
      enabled,
      listedIds: (provider) => {
        asked.push(provider);
        return listings[provider];
      }
    });
    expect(asked).toEqual(["openrouter", "openai", "groq"]);
  });
});

describe("checkModelAvailability", () => {
  it("makes no network call when the cached listing has the id or is missing", async () => {
    const present = fakeGateway(["gpt-5.6"], "fail");
    await expect(
      checkModelAvailability({ provider: "openai", modelId: "gpt-5.6", gateway: present.gateway })
    ).resolves.toBe("available");
    const never = fakeGateway(undefined, "fail");
    await expect(
      checkModelAvailability({ provider: "openai", modelId: "gpt-5.6", gateway: never.gateway })
    ).resolves.toBe("unknown");
    expect(present.listModels).not.toHaveBeenCalled();
    expect(never.listModels).not.toHaveBeenCalled();
  });

  it("confirms an absence against a fresh listing before rejecting", async () => {
    const dead = fakeGateway(["gpt-5.6"], ["gpt-5.6"]);
    await expect(
      checkModelAvailability({
        provider: "openai",
        modelId: "gpt-4-old",
        gateway: dead.gateway,
        now: () => 4_000
      })
    ).resolves.toBe("absent");
    expect(dead.listModels).toHaveBeenCalledWith(true);

    // Released after the cached listing: the refresh finds it.
    const released = fakeGateway(["gpt-5.6"], ["gpt-5.6", "gpt-5.7"]);
    await expect(
      checkModelAvailability({
        provider: "openai",
        modelId: "gpt-5.7",
        gateway: released.gateway,
        now: () => 4_000
      })
    ).resolves.toBe("available");
  });

  it("fails open when the refresh throws or hands back the stale listing", async () => {
    for (const refreshed of ["fail", "stale"] as const) {
      const { gateway } = fakeGateway(["gpt-5.6"], refreshed);
      vi.spyOn(console, "error").mockImplementation(() => {});
      await expect(
        checkModelAvailability({
          provider: "openai",
          modelId: "gpt-4-old",
          gateway,
          now: () => 4_000
        })
      ).resolves.toBe("unknown");
    }
    vi.restoreAllMocks();
  });
});

describe("checkModelAvailability on an id with unlisted forms", () => {
  it("rejects an OpenRouter id missing from a fresh listing and accepts a routing variant", async () => {
    const { gateway } = fakeGateway(["acme/alpha"], ["acme/alpha"]);
    await expect(
      checkModelAvailability({
        provider: "openrouter",
        modelId: "acme/retired:free",
        gateway,
        now: () => 4_000
      })
    ).resolves.toBe("absent");
    await expect(
      checkModelAvailability({ provider: "openrouter", modelId: "acme/alpha:nitro", gateway })
    ).resolves.toBe("available");
  });
});
