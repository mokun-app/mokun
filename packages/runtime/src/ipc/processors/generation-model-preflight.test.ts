import { afterEach, describe, expect, it, vi } from "vitest";

import type { AppSettings } from "../../settings/app-settings.js";
import { failOpenBounds } from "../../utils/deadline.js";
import { opClass, resolveDeadline } from "../../utils/learned-deadline.js";
import {
  MODEL_PREFLIGHT_DEADLINE_MS,
  rejectUnavailableModel
} from "./generation-model-preflight.js";

type PreflightDeps = Parameters<typeof rejectUnavailableModel>[0];

function deps(args: {
  activeProvider: string;
  activeModel: string;
  settingsProvider: string;
  liveIds: string[];
}): { deps: PreflightDeps; asked: string[] } {
  const asked: string[] = [];
  const gateway = {
    listModels: async () => args.liveIds.map((id) => ({ id })),
    knownModelCatalog: () => ({ ids: args.liveIds, fetchedAt: Date.now() + 1 })
  };
  return {
    asked,
    deps: {
      store: {
        getState: () => ({ activeProvider: args.activeProvider, activeModel: args.activeModel })
      } as unknown as PreflightDeps["store"],
      getSettings: () => ({ provider: args.settingsProvider }) as AppSettings,
      gatewayForProvider: ((provider: string) => {
        asked.push(provider);
        return gateway;
      }) as unknown as NonNullable<PreflightDeps["gatewayForProvider"]>
    }
  };
}

describe("rejectUnavailableModel", () => {
  afterEach(() => vi.useRealTimers());

  it("rejects a persisted pick its authoritative provider no longer lists", async () => {
    const { deps: d, asked } = deps({
      activeProvider: "openai",
      activeModel: "gpt-4-old",
      settingsProvider: "lmstudio",
      liveIds: ["gpt-5.6"]
    });
    const rejection = await rejectUnavailableModel(d);
    expect(asked).toEqual(["openai"]);
    expect(rejection).toMatchObject({
      success: false,
      code: "model_not_found",
      reason:
        "Model not available: “gpt-4-old” is not in OpenAI's current model list. Pick another model in the model picker, then send again.",
      displayPhrases: { reason: { key: "error.notice" } }
    });
  });

  it("rejects a retired OpenRouter variant but lets routing variants and presets through", async () => {
    const pick = (activeModel: string) =>
      deps({
        activeProvider: "openrouter",
        activeModel,
        settingsProvider: "lmstudio",
        liveIds: ["acme/alpha", "acme/beta:free"]
      }).deps;
    await expect(rejectUnavailableModel(pick("acme/gone:free"))).resolves.toMatchObject({
      code: "model_not_found"
    });
    await expect(rejectUnavailableModel(pick("acme/alpha:nitro"))).resolves.toBeUndefined();
    await expect(rejectUnavailableModel(pick("@preset/team-default"))).resolves.toBeUndefined();
  });

  it("resolves a pick-less chat to the settings provider and fails open on local servers", async () => {
    const { deps: d, asked } = deps({
      activeProvider: "",
      activeModel: "whatever-the-server-serves",
      settingsProvider: "lmstudio",
      liveIds: ["qwen3.6"]
    });
    await expect(rejectUnavailableModel(d)).resolves.toBeUndefined();
    expect(asked).toEqual(["lmstudio"]);
  });

  it("refuses a send while no provider is chosen, without asking any gateway", async () => {
    const { deps: d, asked } = deps({
      activeProvider: "",
      activeModel: "",
      settingsProvider: "",
      liveIds: []
    });
    await expect(rejectUnavailableModel(d)).resolves.toMatchObject({
      success: false,
      code: "provider_unselected",
      remedy: "open_providers",
      reason: "No model set up yet: Add a model to get answers.",
      displayPhrases: { reason: { key: "error.notice" } }
    });
    expect(asked).toEqual([]);
  });

  it("sends normally when the pick is listed", async () => {
    const { deps: d } = deps({
      activeProvider: "openai",
      activeModel: "gpt-5.6",
      settingsProvider: "openai",
      liveIds: ["gpt-5.6"]
    });
    await expect(rejectUnavailableModel(d)).resolves.toBeUndefined();
  });

  it("fails open when settings cannot be read", async () => {
    const { deps: d } = deps({
      activeProvider: "openai",
      activeModel: "gpt-4-old",
      settingsProvider: "openai",
      liveIds: ["gpt-5.6"]
    });
    d.getSettings = () => {
      throw new Error("settings updater not wired");
    };
    await expect(rejectUnavailableModel(d)).resolves.toBeUndefined();
  });

  it("fails open when the confirming refresh hangs past the deadline, and waits longer next time", async () => {
    vi.useFakeTimers();
    const { deps: d } = deps({
      activeProvider: "openai",
      activeModel: "gpt-4-old",
      settingsProvider: "openai",
      liveIds: ["gpt-5.6"]
    });
    const hanging = {
      listModels: () => new Promise<never>(() => undefined),
      knownModelCatalog: () => ({ ids: ["gpt-5.6"], fetchedAt: 0 })
    };
    d.gatewayForProvider = (() => hanging) as unknown as NonNullable<
      PreflightDeps["gatewayForProvider"]
    >;
    const key = opClass("preflight", "model-listing", "openai");
    const bounds = failOpenBounds(MODEL_PREFLIGHT_DEADLINE_MS);
    expect(resolveDeadline(key, bounds)).toMatchObject({
      ms: MODEL_PREFLIGHT_DEADLINE_MS,
      basis: "prior"
    });
    const pending = rejectUnavailableModel(d);
    await vi.advanceTimersByTimeAsync(MODEL_PREFLIGHT_DEADLINE_MS);
    await expect(pending).resolves.toBeUndefined();
    expect(resolveDeadline(key, bounds)).toMatchObject({
      ms: 2 * MODEL_PREFLIGHT_DEADLINE_MS,
      backoff: 1
    });
  });
});
