// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

import { useProviderKeyFlow } from "./use-provider-key-flow.js";
import type { OnboardingDeps } from "./onboarding-deps.js";

describe("useProviderKeyFlow cancel", () => {
  it("takes a new key out of the keyring and out of the runtime", async () => {
    const clear = vi.fn(async () => undefined);
    const syncToRuntime = vi.fn(async (_change?: unknown) => undefined);
    const record = { providerApiKeys: {} };
    const deps = {
      settings: { load: async () => record },
      setup: {
        settings: { load: async () => record, save: async () => undefined },
        providers: {
          test: async () => ({ success: false }),
          getModels: async () => ({ models: [] })
        },
        credentials: { status: async () => [], set: async () => undefined, clear },
        syncToRuntime,
        chooseModel: async () => false
      }
    } as unknown as OnboardingDeps;
    const entry = {
      id: "anthropic",
      name: "Anthropic",
      description: "",
      isLocal: false,
      requiresApiKey: true,
      defaultBaseUrl: "",
      isActive: false,
      keyedCredentials: false
    };
    const onClose = vi.fn();
    const { result } = renderHook(() =>
      useProviderKeyFlow(
        { kind: "provider", entry, keySaved: false },
        deps,
        onClose,
        () => undefined
      )
    );
    act(() => result.current.setKey("sk-made-up"));
    await act(() => result.current.fetchModels());
    await act(() => result.current.cancel());
    expect(clear).toHaveBeenCalledWith("anthropicApiKey");
    expect(syncToRuntime).toHaveBeenCalledWith({ changed: ["anthropicApiKey"] });
    expect(syncToRuntime).toHaveBeenLastCalledWith({ removed: ["anthropicApiKey"] });
    expect(onClose).toHaveBeenCalled();
  });
});
