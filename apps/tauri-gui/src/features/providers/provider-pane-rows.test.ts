import { describe, expect, it } from "vitest";
import type { ConnectedProviderRow } from "../../domain/connected-providers.js";
import type { ProviderCatalogStatusRow } from "../../domain/provider-catalog-status.js";
import type { ProviderEntry } from "./provider-catalog.js";
import {
  providerHeaderStatus,
  providerListStatus,
  selectionAfterRemoval,
  splitSetupProviders,
  withPendingProviders
} from "./provider-pane-rows.js";

const NOW = 1_700_000_000_000;

function row(patch: Partial<ConnectedProviderRow> = {}): ConnectedProviderRow {
  return {
    provider: "openrouter",
    label: "OpenRouter",
    kind: "apiKey",
    enabledModelCount: 6,
    credential: "ok",
    isLive: false,
    selfHosted: false,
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

describe("providerListStatus", () => {
  it("leaves the model count alone when nothing needs doing", () => {
    expect(providerListStatus(row(), status())).toEqual({ line: null, offline: false });
    expect(providerListStatus(row({ kind: "local" }), undefined).line).toBeNull();
  });

  it("shows no signal for a stale or unchecked catalog", () => {
    const stale = status({ state: "stale", catalogFetchedAt: NOW - 7_200_000 });
    expect(providerListStatus(row(), stale)).toEqual({ line: null, offline: false });
    expect(providerListStatus(row(), status({ state: "unchecked" })).line).toBeNull();
  });

  it("puts a credential problem before Offline, always with a dot and words", () => {
    const down = status({ state: "unreachable" });
    expect(providerListStatus(row({ credential: "rejected" }), down)).toEqual({
      line: { text: "Key rejected", tone: "danger", dot: true },
      offline: false
    });
    expect(
      providerListStatus(row({ credential: "expired", kind: "plan" }), undefined).line
    ).toEqual({ text: "Sign-in expired", tone: "danger", dot: true });
    expect(providerListStatus(row({ credential: "missing" }), undefined).line).toEqual({
      text: "Key missing",
      tone: "warning",
      dot: true
    });
    expect(
      providerListStatus(row({ credential: "missing", kind: "plan" }), undefined).line?.text
    ).toBe("Sign-in needed");
  });

  it("names Offline, which dims the row, before 'Choose models'", () => {
    const down = status({ state: "unreachable" });
    expect(providerListStatus(row({ kind: "custom", enabledModelCount: 0 }), down)).toEqual({
      line: { text: "Offline", tone: "danger", dot: true },
      offline: true
    });
    expect(providerListStatus(row({ enabledModelCount: 0 }), status())).toEqual({
      line: { text: "Choose models", tone: "accent", dot: false },
      offline: false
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
    expect(
      providerHeaderStatus(row(), status({ state: "stale", modelCount: 3 }), NOW, "en")
    ).toEqual({ text: "Key works · 3 models listed", tone: "normal", dot: false });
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
    expect(rows.map((r) => r.selfHosted)).toEqual([false, false, false]);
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
