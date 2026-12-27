import { describe, expect, it, vi } from "vitest";

import { ModelDiscoveryService } from "./model-discovery-service.js";
import type { CatalogGateway } from "./model-catalog-listing.js";

const SLOT = "custom:orchard";

function service(baseUrl: string, listModels: CatalogGateway["listModels"]) {
  const gateway: CatalogGateway = { listModels, getEndpointUrl: () => baseUrl };
  return new ModelDiscoveryService({ resolveGateway: () => gateway, defaultProvider: () => SLOT });
}

describe("a custom slot without a base URL", () => {
  it("is not asked and reads as not set up, never unreachable", async () => {
    const listModels = vi.fn(() =>
      Promise.reject(new TypeError("Failed to parse URL from /models"))
    );
    const discovery = service("", listModels);
    await discovery.revalidateOnOpen([SLOT], { automatic: true });
    await expect(discovery.discover({ provider: SLOT })).rejects.toThrow("no base URL");
    expect(listModels).not.toHaveBeenCalled();
    expect(discovery.statusRows()).toMatchObject([
      { provider: SLOT, state: "notSetUp", lastError: null }
    ]);
  });
});
