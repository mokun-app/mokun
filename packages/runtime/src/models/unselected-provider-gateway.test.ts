import { afterEach, describe, expect, it, vi } from "vitest";

import { defaultSettings } from "../settings/app-settings.js";
import {
  normalizeProviderError,
  providerUnselectedNoticePhrase
} from "../provider/provider-errors.js";
import { createGateway, getProviderConnectionInfo } from "../provider/provider-factory.js";
import { RoleGatewayRegistry } from "../provider/role-gateway-registry.js";
import {
  ProviderNotSelectedError,
  UnselectedProviderGateway
} from "./unselected-provider-gateway.js";
import { renderBasePhrase } from "../agent/presentation/display-catalog/render-phrase.js";

const request = { model: "m", messages: [] };

describe("no provider chosen", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("builds a gateway with no endpoint, and no connection to probe", () => {
    const gateway = createGateway(defaultSettings);
    expect(gateway).toBeInstanceOf(UnselectedProviderGateway);
    expect(gateway.getEndpointUrl?.()).toBe("");
    expect(getProviderConnectionInfo(defaultSettings)).toEqual({ baseUrl: "", apiKey: "" });
  });

  it("never touches the network", async () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error("network used")));
    vi.stubGlobal("fetch", fetchSpy);
    const gateway = createGateway({ ...defaultSettings, provider: "  " });

    await expect(gateway.listModels(true)).resolves.toEqual([]);
    await expect(gateway.ping()).resolves.toBe(false);
    await expect(gateway.createChatCompletion(request)).rejects.toBeInstanceOf(
      ProviderNotSelectedError
    );
    await expect(gateway.streamChatCompletion(request).next()).rejects.toBeInstanceOf(
      ProviderNotSelectedError
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("serves an empty provider id from the default gateway, a named one from its own", () => {
    const registry = new RoleGatewayRegistry(
      () => defaultSettings,
      () => createGateway(defaultSettings)
    );
    expect(registry.gatewayForProvider("")).toBeInstanceOf(UnselectedProviderGateway);
    expect(registry.gatewayForProvider("ollama")).not.toBeInstanceOf(UnselectedProviderGateway);
  });

  it("reads as a missing choice, not a connection failure", () => {
    const normalized = normalizeProviderError(new ProviderNotSelectedError());
    expect(normalized.kind).toBe("provider_unselected");
    expect(normalized.title).toBe("No model set up yet");
    expect(renderBasePhrase(providerUnselectedNoticePhrase())).toBe(
      "No model set up yet: Add a model to get answers."
    );
  });
});
