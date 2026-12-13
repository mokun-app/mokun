import { describe, expect, it } from "vitest";
import type { ConnectedProviderRow } from "../../domain/connected-providers.js";
import type { ProviderCatalogStatusRow } from "../../domain/provider-catalog-status.js";
import type { ProviderEntry } from "./provider-catalog.js";
import {
  providerHeaderStatus,
  providerLine,
  selectionAfterRemoval,
  splitSetupProviders,
  withPendingProviders
} from "./provider-pane-rows.js";

const NOW = 1_700_000_000_000;
const ctx = { device: "this PC", now: NOW, locale: "en" };

function row(patch: Partial<ConnectedProviderRow> = {}): ConnectedProviderRow {
  return {
    provider: "openrouter",
    label: "OpenRouter",
    kind: "apiKey",
    enabledModelCount: 6,
    credential: "ok",
    isLive: false,
    ...patch
  };
}

function status(patch: Partial<ProviderCatalogStatusRow> = {}): ProviderCatalogStatusRow {
  return {
    provider: "openrouter",
    isDefault: false,
    state: "ok",
    modelCount: 464,
    catalogFetchedAt: NOW,
    lastCheckedAt: NOW,
    lastError: null,
    nextRetryAt: null,
    ...patch
  };
}

function entry(id: string, patch: Partial<ProviderEntry> = {}): ProviderEntry {
  return {
    id,
    name: id,
    description: "",
    isLocal: false,
    requiresApiKey: true,
    defaultBaseUrl: "",
    isActive: false,
    ...patch
  };
}

describe("providerLine", () => {
  it("says kind and model count when all is well", () => {
    expect(providerLine(row(), status(), ctx)).toEqual({
      text: "API key · 6 models",
      tone: "normal",
      dot: false
    });
    expect(providerLine(row({ kind: "local", enabledModelCount: 1 }), undefined, ctx).text).toBe(
      "On this PC · 1 model"
    );
  });

  it("puts a credential problem before reachability, always with a dot and words", () => {
    const rejected = providerLine(
      row({ credential: "rejected", enabledModelCount: 1 }),
      status({ state: "unreachable" }),
      ctx
    );
    expect(rejected).toEqual({ text: "Key rejected · 1 model paused", tone: "danger", dot: true });
    expect(
      providerLine(row({ credential: "missing", enabledModelCount: 0 }), undefined, ctx).text
    ).toBe("Needs an API key");
    expect(
      providerLine(
        row({ credential: "expired", kind: "plan", enabledModelCount: 2 }),
        undefined,
        ctx
      ).text
    ).toBe("Sign-in expired · 2 models paused");
    expect(providerLine(row({ credential: "missing", kind: "plan" }), undefined, ctx).text).toBe(
      "Not signed in"
    );
  });

  it("names an unreachable or out-of-date provider, then 'Choose models' for an empty one", () => {
    expect(providerLine(row({ kind: "custom" }), status({ state: "unreachable" }), ctx).text).toBe(
      "Custom endpoint · unreachable"
    );
    expect(
      providerLine(row(), status({ state: "stale", catalogFetchedAt: NOW - 7_200_000 }), ctx)
    ).toMatchObject({
      tone: "warning",
      dot: true
    });
    expect(providerLine(row({ enabledModelCount: 0 }), status(), ctx)).toEqual({
      text: "Choose models",
      tone: "accent",
      dot: true
    });
  });
});

describe("providerHeaderStatus", () => {
  it("counts the listed models and reports a rejected key", () => {
    expect(providerHeaderStatus(row(), status(), NOW, "en")).toEqual({
      text: "Key works · 464 models listed",
      tone: "normal",
      dot: false
    });
    expect(providerHeaderStatus(row({ kind: "local" }), status(), NOW, "en").text).toBe(
      "Reachable · 464 models listed"
    );
    expect(providerHeaderStatus(row({ credential: "rejected" }), status(), NOW, "en").tone).toBe(
      "danger"
    );
    expect(providerHeaderStatus(row({ credential: "missing" }), undefined, NOW, "en").text).toBe(
      "Not set up yet"
    );
  });
});

describe("withPendingProviders", () => {
  const providers = [
    entry("openai"),
    entry("chatgpt", { signIn: "chatgpt-plan" }),
    entry("custom:a1", { name: "Team" })
  ];

  it("appends a just-added provider that needs its key, and keeps listed ones once", () => {
    const rows = withPendingProviders(
      [row({ provider: "openai", label: "OpenAI" })],
      ["openai", "chatgpt", "custom:a1"],
      providers,
      null
    );
    expect(rows.map((r) => [r.provider, r.credential, r.kind])).toEqual([
      ["openai", "ok", "apiKey"],
      ["chatgpt", "missing", "plan"],
      ["custom:a1", "notRequired", "custom"]
    ]);
  });
});

describe("splitSetupProviders / selectionAfterRemoval", () => {
  it("offers key providers and the plan apart from local and custom ones", () => {
    const split = splitSetupProviders([
      entry("openai"),
      entry("lmstudio", { isLocal: true }),
      entry("custom"),
      entry("chatgpt", { signIn: "chatgpt-plan" })
    ]);
    expect(split.keyProviders.map((e) => e.id)).toEqual(["openai"]);
    expect(split.plan?.id).toBe("chatgpt");
  });

  it("hands the selection to the neighbour, or to nothing when the list empties", () => {
    const rows = [{ provider: "a" }, { provider: "b" }, { provider: "c" }];
    expect(selectionAfterRemoval(rows, "b")).toBe("c");
    expect(selectionAfterRemoval(rows, "c")).toBe("b");
    expect(selectionAfterRemoval([{ provider: "a" }], "a")).toBeNull();
  });
});
