import { describe, expect, it, vi } from "vitest";
import { defaultSettings } from "../settings/default-settings.js";
import { RoleGatewayRegistry, forwardingGateway } from "./role-gateway-registry.js";
import type { ProviderGateway } from "../models/provider-types.js";

function stubGateway(label: string): ProviderGateway {
  return {
    listModels: vi.fn(async () => [{ id: label, object: "model", owned_by: "test" }]),
    createChatCompletion: vi.fn(),
    streamChatCompletion: vi.fn(),
    ping: vi.fn(async () => ({ ok: true })),
    updateConfig: vi.fn()
  } as unknown as ProviderGateway;
}

describe("RoleGatewayRegistry", () => {
  it("returns the default gateway without a pick", () => {
    const primary = stubGateway("primary");
    const registry = new RoleGatewayRegistry(
      () => ({ ...defaultSettings, provider: "lmstudio" }),
      () => primary
    );
    expect(registry.gatewayForPick()).toBe(primary);
  });

  it("runs the session's picked provider and caches a secondary gateway", () => {
    const primary = stubGateway("primary");
    const settings = {
      ...defaultSettings,
      provider: "lmstudio",
      ollamaBaseUrl: "http://127.0.0.1:11434/v1"
    };
    const registry = new RoleGatewayRegistry(
      () => settings,
      () => primary
    );
    const sessionGw = registry.gatewayForPick({ provider: "ollama" });
    expect(sessionGw).not.toBe(primary);
    expect(registry.gatewayForPick({ provider: "ollama" })).toBe(sessionGw);
    expect(registry.gatewayForProvider("ollama")).toBe(sessionGw);
    // A pick on the settings provider is the hot-swappable primary gateway.
    expect(registry.gatewayForPick({ provider: "lmstudio" })).toBe(primary);
    expect(registry.gatewayForPick({ provider: " " })).toBe(primary);
  });

  it("forwardingGateway follows the resolved target, optional members included", async () => {
    const a = { ...stubGateway("a"), getProbeHeaders: () => ({ x: "a" }) } as ProviderGateway;
    const b = stubGateway("b");
    let current: ProviderGateway = a;
    const handle = forwardingGateway(() => current);
    expect(handle.getProbeHeaders?.()).toEqual({ x: "a" });
    expect((await handle.listModels())[0]?.id).toBe("a");
    current = b;
    expect(handle.getProbeHeaders).toBeUndefined();
    expect((await handle.listModels())[0]?.id).toBe("b");
  });
});
