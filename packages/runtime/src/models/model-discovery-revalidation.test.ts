import { beforeEach, describe, expect, it } from "vitest";

import type { ProviderModel } from "../provider/openai-provider-types.js";
import type { KnownModelCatalog } from "../provider/provider-types.js";
import { ModelDiscoveryService } from "./model-discovery-service.js";

const HOUR = 60 * 60_000;
const clock = { t: 1_700_000_000_000 };

/** A hosted gateway answering from a script; `failing` makes every listing throw. */
class ScriptedGateway {
  calls = 0;
  failing = false;
  private live: KnownModelCatalog | undefined;
  private release: (() => void) | null = null;
  private held = false;

  constructor(
    readonly baseUrl: string,
    private ids: string[]
  ) {}

  holdReplies(): void {
    this.held = true;
  }

  releaseReplies(): void {
    this.held = false;
    this.release?.();
  }

  getEndpointUrl(): string {
    return this.baseUrl;
  }

  knownModelCatalog(): KnownModelCatalog | undefined {
    return this.live;
  }

  async listModels(): Promise<ProviderModel[]> {
    this.calls += 1;
    const startedAt = clock.t;
    if (this.held) await new Promise<void>((resolve) => (this.release = resolve));
    if (this.failing) throw new Error("503 unavailable");
    this.live = { ids: this.ids, fetchedAt: startedAt };
    return this.ids.map((id) => ({ id }));
  }
}

function serviceFor(gateways: Record<string, ScriptedGateway>): ModelDiscoveryService {
  return new ModelDiscoveryService({
    resolveGateway: (provider) => {
      const gateway = gateways[provider];
      if (!gateway) throw new Error(`no gateway for ${provider}`);
      return gateway;
    },
    defaultProvider: () => "main",
    now: () => clock.t
  });
}

describe("ModelDiscoveryService.listedModelIds", () => {
  beforeEach(() => {
    clock.t = 1_700_000_000_000;
  });

  it("is evidence after a live listing, and the same set until the next listing", async () => {
    const gateway = new ScriptedGateway("https://a.example.test/v1", ["alpha", "beta"]);
    const service = serviceFor({ a: gateway });
    expect(service.listedModelIds("a")).toBeUndefined();

    await service.refresh("a", "explicit");
    const ids = service.listedModelIds("a");
    expect([...(ids ?? [])]).toEqual(["alpha", "beta"]);
    expect(service.listedModelIds("a")).toBe(ids);
  });

  it("is withdrawn while the last attempt failed", async () => {
    const gateway = new ScriptedGateway("https://a.example.test/v1", ["alpha"]);
    const service = serviceFor({ a: gateway });
    await service.refresh("a", "explicit");
    expect(service.listedModelIds("a")).toBeDefined();

    gateway.failing = true;
    await service.refresh("a", "explicit");
    expect(service.listedModelIds("a")).toBeUndefined();

    gateway.failing = false;
    await service.refresh("a", "explicit");
    expect(service.listedModelIds("a")).toBeDefined();
  });
});

describe("ModelDiscoveryService.revalidateProviders", () => {
  beforeEach(() => {
    clock.t = 1_700_000_000_000;
  });

  it("fetches each due provider once and starts nothing for an empty id or a repeat", async () => {
    const a = new ScriptedGateway("https://a.example.test/v1", ["alpha"]);
    const b = new ScriptedGateway("https://b.example.test/v1", ["beta"]);
    const service = serviceFor({ a, b });

    await service.revalidateProviders(["a", "", "b", "a"]);

    expect([a.calls, b.calls]).toEqual([1, 1]);
    expect(service.listedModelIds("b")).toBeDefined();
  });

  it("makes no request for a provider whose catalog is within its TTL", async () => {
    const a = new ScriptedGateway("https://a.example.test/v1", ["alpha"]);
    const service = serviceFor({ a });
    await service.revalidateProviders(["a"]);
    clock.t += HOUR;

    await service.revalidateProviders(["a"]);
    expect(a.calls).toBe(1);

    clock.t += 6 * HOUR;
    await service.revalidateProviders(["a"]);
    expect(a.calls).toBe(2);
  });

  it("returns before a slow provider answers and joins the fetch already running", async () => {
    const a = new ScriptedGateway("https://a.example.test/v1", ["alpha"]);
    a.holdReplies();
    const service = serviceFor({ a });

    const done = service.revalidateProviders(["a"]);
    expect(service.listedModelIds("a")).toBeUndefined();
    void service.revalidateProviders(["a"]);
    expect(a.calls).toBe(1);

    a.releaseReplies();
    await done;
    expect(service.listedModelIds("a")).toBeDefined();
  });

  it("swallows a failing or unconfigured provider and waits out its backoff", async () => {
    const a = new ScriptedGateway("https://a.example.test/v1", ["alpha"]);
    a.failing = true;
    const service = serviceFor({ a });

    await expect(service.revalidateProviders(["a", "unconfigured"])).resolves.toBeUndefined();
    expect(a.calls).toBe(1);
    expect(service.listedModelIds("a")).toBeUndefined();

    await service.revalidateProviders(["a"]);
    expect(a.calls).toBe(1);
  });
});
