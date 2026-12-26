import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it } from "vitest";

import type { ProviderModel } from "../provider/openai-provider-types.js";
import type { KnownModelCatalog, ModelCatalogSeed } from "./provider-types.js";
import { ModelDiscoveryService, type ModelDiscoveryDeps } from "./model-discovery-service.js";
import { parseAnthropicModelServingCatalog } from "./serving-model-discovery.js";
import { parseLmStudioServingModels } from "./local-serving-model-discovery.js";
import {
  getServingModelDescriptor,
  recordServingModelDescriptor,
  resetServingModelDescriptors
} from "./serving-model-registry.js";

const HOSTED_URL = "https://api.example.test/v1";
const LOCAL_URL = "http://127.0.0.1:1234/v1";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const clock = { t: 1_700_000_000_000 };

type Step =
  | { kind: "live"; models: ProviderModel[]; etag?: string }
  | { kind: "throw"; message: string; status?: number }
  | { kind: "silent-empty"; message: string };

/** A gateway whose next answers are scripted; it keeps the evidence members honest. */
class FakeGateway {
  calls = 0;
  seeds: ModelCatalogSeed[] = [];
  private live: KnownModelCatalog | undefined;
  private failure: string | undefined;
  private steps: Step[] = [];
  private gate: Promise<void> | null = null;

  constructor(readonly baseUrl: string) {}

  script(...steps: Step[]): this {
    this.steps.push(...steps);
    return this;
  }

  holdNextReply(): () => void {
    let release!: () => void;
    this.gate = new Promise<void>((resolve) => (release = resolve));
    return release;
  }

  getEndpointUrl(): string {
    return this.baseUrl;
  }

  knownModelCatalog(): KnownModelCatalog | undefined {
    return this.live;
  }

  seedModelCatalog(seed: ModelCatalogSeed): void {
    this.seeds.push(seed);
  }

  modelListFailure(): string | undefined {
    return this.failure;
  }

  modelListFailureStatus?: () => number | undefined;
  sendsApiKey?: () => boolean;

  async listModels(): Promise<ProviderModel[]> {
    this.calls += 1;
    const startedAt = clock.t;
    const gate = this.gate;
    this.gate = null;
    if (gate) await gate;
    const step = this.steps.shift();
    if (!step) throw new Error("unscripted listModels call");
    if (step.kind === "throw") {
      this.failure = step.message;
      throw Object.assign(new Error(step.message), step.status ? { status: step.status } : {});
    }
    if (step.kind === "silent-empty") {
      this.failure = step.message;
      return [];
    }
    this.failure = undefined;
    this.live = {
      ids: step.models.map((m) => m.id),
      fetchedAt: startedAt,
      ...(step.etag ? { etag: step.etag } : {})
    };
    return step.models;
  }
}

function live(...ids: string[]): Step {
  return { kind: "live", models: ids.map((id) => ({ id })) };
}

function fail(message: string): Step {
  return { kind: "throw", message };
}

function rejected(status: number): Step {
  return { kind: "throw", message: `Provider request failed with ${status}`, status };
}

function serviceFor(
  gateways: Record<string, FakeGateway>,
  options: { cachePath?: string; defaultProvider?: string } = {}
): ModelDiscoveryService {
  const deps: ModelDiscoveryDeps = {
    resolveGateway: (provider) => {
      const gateway = gateways[provider];
      if (!gateway) throw new Error(`no gateway for ${provider}`);
      return gateway;
    },
    defaultProvider: () => options.defaultProvider ?? "main",
    now: () => clock.t,
    ...(options.cachePath ? { cachePath: options.cachePath } : {})
  };
  return new ModelDiscoveryService(deps);
}

function cacheFile(): string {
  return path.join(makeTempDirSync("mokun-catalog-"), "provider-model-catalog.json");
}

describe("ModelDiscoveryService", () => {
  beforeEach(() => {
    resetServingModelDescriptors();
    clock.t = 1_700_000_000_000;
  });

  describe("discovery", () => {
    it("returns live models when the gateway lists them", async () => {
      const gateway = new FakeGateway(LOCAL_URL).script(live("qwen3.5-35b-a3b"));
      const catalog = await serviceFor({ main: gateway }).discover();

      expect(catalog.source).toBe("live");
      expect(catalog.models[0]?.id).toBe("qwen3.5-35b-a3b");
    });

    it("attaches endpoint-scoped native serving metadata", async () => {
      const descriptor = parseLmStudioServingModels(
        { models: [{ key: "alias", architecture: "qwen35" }] },
        "alias"
      )!;
      recordServingModelDescriptor(LOCAL_URL, descriptor);
      const gateway = new FakeGateway(LOCAL_URL).script(live("alias"));

      const catalog = await serviceFor({ main: gateway }).discover();
      expect(catalog.models[0]?.serving?.architecture.value).toBe("qwen35");
    });

    it("falls back to the last known catalog when a refresh fails", async () => {
      const gateway = new FakeGateway(HOSTED_URL).script(
        live("first"),
        fail("provider unavailable")
      );
      const service = serviceFor({ main: gateway });

      const first = await service.discover();
      const second = await service.discover();

      expect(first.source).toBe("live");
      expect(second.source).toBe("cache");
      expect(second.models[0]?.id).toBe("first");
    });

    it("throws the gateway's error when it fails and nothing is known", async () => {
      const gateway = new FakeGateway(HOSTED_URL).script(fail("502 bad gateway"));
      await expect(serviceFor({ main: gateway }).discover()).rejects.toThrow("502 bad gateway");
    });

    it("keeps a gateway's fallback list (configured deployments) for the picker", async () => {
      const gateway = new FakeGateway(HOSTED_URL);
      gateway.knownModelCatalog = () => undefined;
      gateway.listModels = async () => [{ id: "deployment-a" }];
      const service = serviceFor({ main: gateway });

      const catalog = await service.discover();

      expect(catalog).toMatchObject({ source: "cache", models: [{ id: "deployment-a" }] });
      expect(service.statusRows()[0]).toMatchObject({ state: "unreachable", modelCount: 1 });
    });

    it("lets two concurrent requests share one fetch", async () => {
      const gateway = new FakeGateway(HOSTED_URL).script(live("a"));
      const release = gateway.holdNextReply();
      const service = serviceFor({ main: gateway });

      const first = service.discover({ trigger: "explicit" });
      const second = service.discover({ trigger: "automatic" });
      release();
      const [a, b] = await Promise.all([first, second]);

      expect(gateway.calls).toBe(1);
      expect(a).toEqual(b);
    });
  });

  describe("a credential the endpoint turned away", () => {
    it("marks a 401/403 listing as rejected until a listing succeeds", async () => {
      const gateway = new FakeGateway(HOSTED_URL).script(
        rejected(401),
        { kind: "throw", message: "upstream timeout" },
        rejected(403),
        live("a")
      );
      const service = serviceFor({ main: gateway });

      await service.refresh("main", "explicit");
      expect(service.authRejected("main")).toBe(true);
      await service.refresh("main", "explicit");
      expect(service.authRejected("main")).toBe(false);
      await service.refresh("main", "explicit");
      expect(service.authRejected("main")).toBe(true);
      await service.refresh("main", "explicit");
      expect(service.authRejected("main")).toBe(false);
    });

    it("reads the status from a gateway that answers with its cached list instead of throwing", async () => {
      const gateway = new FakeGateway(HOSTED_URL).script(live("a"));
      const service = serviceFor({ main: gateway });
      await service.refresh("main", "explicit");
      clock.t += MINUTE;
      gateway.modelListFailureStatus = () => 401;
      gateway.listModels = async () => [{ id: "a" }];
      await service.refresh("main", "explicit");
      expect(service.authRejected("main")).toBe(true);
    });

    it("does not count a 401 to a listing sent without a key", async () => {
      const gateway = new FakeGateway(HOSTED_URL).script(rejected(401));
      gateway.sendsApiKey = () => false;
      const service = serviceFor({ main: gateway });
      await service.refresh("main", "explicit");
      expect(service.authRejected("main")).toBe(false);
    });

    it("marks a provider rejected when a chat request was turned away, until a listing succeeds", async () => {
      const gateway = new FakeGateway(HOSTED_URL).script(live("a"));
      const service = serviceFor({ main: gateway });
      const changes: number[] = [];
      service.onChange(() => changes.push(1));

      service.noteAuthRejected("main");
      service.noteAuthRejected("main");
      expect(service.authRejected("main")).toBe(true);
      expect(changes).toHaveLength(1);

      await service.refresh("main", "explicit");
      expect(service.authRejected("main")).toBe(false);
    });

    it("survives a restart through the catalog file", async () => {
      const cachePath = cacheFile();
      const gateway = new FakeGateway(HOSTED_URL).script(rejected(401));
      await serviceFor({ main: gateway }, { cachePath }).refresh("main", "explicit");

      const restarted = serviceFor({ main: new FakeGateway(HOSTED_URL) }, { cachePath });
      expect(restarted.authRejected("main")).toBe(true);
    });
  });

  describe("a connection replaced mid-attempt", () => {
    it("starts a new attempt on the new gateway and keeps the old failure off the row", async () => {
      const keyless = new FakeGateway(HOSTED_URL).script(fail("401 x-api-key header is required"));
      const keyed = new FakeGateway(HOSTED_URL).script(live("claude-a"));
      const gateways = { main: keyless };
      const service = serviceFor(gateways);
      const releaseKeyless = keyless.holdNextReply();

      const stale = service.discover({ trigger: "automatic" });
      gateways.main = keyed;
      const fresh = service.discover({ trigger: "explicit" });
      await expect(fresh).resolves.toMatchObject({ source: "live" });
      releaseKeyless();
      await stale.catch(() => undefined);

      expect(keyless.calls).toBe(1);
      expect(keyed.calls).toBe(1);
      expect(service.statusRows()[0]).toMatchObject({ state: "ok", modelCount: 1 });
      expect(service.statusRows()[0]?.lastError).toBeNull();
      expect(service.needsRevalidation()).toBe(false);
    });

    it("does not record a superseded attempt's failure or start a backoff", async () => {
      const keyless = new FakeGateway(HOSTED_URL).script(fail("401 x-api-key header is required"));
      const keyed = new FakeGateway(HOSTED_URL).script(live("claude-a"));
      const gateways = { main: keyless };
      const service = serviceFor(gateways);
      const changes: number[] = [];
      service.onChange(() => changes.push(changes.length));
      const releaseKeyless = keyless.holdNextReply();

      const stale = service.refresh("main", "automatic");
      gateways.main = keyed;
      releaseKeyless();
      const outcome = await stale;

      expect(outcome).toEqual({ catalog: null, error: null });
      expect(changes).toEqual([]);
      expect(service.needsRevalidation()).toBe(true);
      await service.discover({ trigger: "automatic" });
      expect(service.statusRows()[0]).toMatchObject({ state: "ok" });
    });

    it("still shows a failure of the current connection", async () => {
      const gateway = new FakeGateway(HOSTED_URL).script(fail("401 wrong key"));
      const service = serviceFor({ main: gateway });

      await expect(service.discover()).rejects.toThrow("401 wrong key");
      expect(service.statusRows()[0]).toMatchObject({ state: "unreachable" });
    });
  });

  describe("no provider chosen", () => {
    it("contacts nothing and lists no status row for the default", async () => {
      const gateway = new FakeGateway(LOCAL_URL);
      const service = serviceFor({ main: gateway }, { defaultProvider: "" });

      expect(service.needsRevalidation()).toBe(false);
      expect(service.startDefaultProvider({ revalidate: true })).toEqual({
        cached: null,
        revalidation: null
      });
      await expect(service.discover()).rejects.toThrow("No provider selected");
      expect(gateway.calls).toBe(0);
      expect(service.statusRows()).toEqual([]);
    });

    it("keeps other providers' rows when only the default is missing", async () => {
      const gateway = new FakeGateway(HOSTED_URL).script(live("a"));
      const service = serviceFor({ other: gateway }, { defaultProvider: "" });

      await service.discover({ provider: "other" });

      expect(service.statusRows().map((row) => [row.provider, row.isDefault])).toEqual([
        ["other", false]
      ]);
    });
  });

  describe("loopback fallback", () => {
    it("treats the empty list of a server that is down as unreachable, with no catalog", async () => {
      const gateway = new FakeGateway(LOCAL_URL).script({
        kind: "silent-empty",
        message: "connect ECONNREFUSED 127.0.0.1:1234"
      });
      const service = serviceFor({ main: gateway });

      const started = service.startDefaultProvider({ revalidate: true });
      const outcome = await started.revalidation!;

      expect(outcome.catalog).toBeNull();
      expect(outcome.error).toContain("ECONNREFUSED");
      expect(service.statusRows()[0]).toMatchObject({
        provider: "main",
        state: "unreachable",
        modelCount: 0,
        catalogFetchedAt: null,
        lastError: expect.stringContaining("ECONNREFUSED")
      });
    });

    it("keeps the cached list when the local server goes away later", async () => {
      const gateway = new FakeGateway(LOCAL_URL).script(live("m1"), {
        kind: "silent-empty",
        message: "connection refused"
      });
      const service = serviceFor({ main: gateway });
      await service.discover();
      clock.t += 10 * MINUTE;

      const catalog = await service.discover();

      expect(catalog).toMatchObject({ source: "cache", models: [{ id: "m1" }] });
      expect(service.statusRows()[0]).toMatchObject({
        state: "unreachable",
        modelCount: 1,
        catalogFetchedAt: clock.t - 10 * MINUTE
      });
    });
  });

  describe("stale-while-revalidate at startup", () => {
    it("serves the disk cache at once and revalidates only the default provider when stale", async () => {
      const cachePath = cacheFile();
      const warm = {
        main: new FakeGateway(HOSTED_URL).script(live("m1", "m2")),
        other: new FakeGateway(LOCAL_URL).script(live("o1"))
      };
      const first = serviceFor(warm, { cachePath });
      await first.discover();
      await first.discover({ provider: "other" });

      // A new process: fresh gateways, same disk.
      clock.t += 2 * HOUR;
      const gateways = {
        main: new FakeGateway(HOSTED_URL).script(live("m1", "m2", "m3")),
        other: new FakeGateway(LOCAL_URL)
      };
      const second = serviceFor(gateways, { cachePath });
      const started = second.startDefaultProvider({ revalidate: true });

      expect(started.cached?.models.map((m) => m.id)).toEqual(["m1", "m2"]);
      expect(started.revalidation).toBeNull();
      expect(gateways.main.calls + gateways.other.calls).toBe(0);

      clock.t += 5 * HOUR;
      const stale = second.startDefaultProvider({ revalidate: true });
      expect(stale.cached?.models).toHaveLength(2);
      const outcome = await stale.revalidation!;
      expect(outcome.catalog?.models.map((m) => m.id)).toEqual(["m1", "m2", "m3"]);
      expect(gateways.main.calls).toBe(1);
      expect(gateways.other.calls).toBe(0);
    });

    it("serves the cache but never fetches when automatic refresh is off", () => {
      const cachePath = cacheFile();
      const gateway = new FakeGateway(HOSTED_URL);
      writeFileSync(
        cachePath,
        JSON.stringify({
          schemaVersion: 1,
          providers: {
            main: {
              baseUrl: HOSTED_URL,
              models: [{ id: "m1" }],
              fetchedAt: clock.t - 24 * HOUR,
              lastCheckedAt: clock.t - 24 * HOUR,
              lastError: null
            }
          }
        })
      );
      const started = serviceFor({ main: gateway }, { cachePath }).startDefaultProvider({
        revalidate: false
      });

      expect(started.cached?.models).toHaveLength(1);
      expect(started.revalidation).toBeNull();
      expect(gateway.calls).toBe(0);
    });

    it("fetches when nothing is cached", async () => {
      const gateway = new FakeGateway(HOSTED_URL).script(live("m1"));
      const started = serviceFor({ main: gateway }).startDefaultProvider({ revalidate: true });

      expect(started.cached).toBeNull();
      expect((await started.revalidation!).catalog?.source).toBe("live");
    });

    it("expires a loopback catalog after five minutes and a hosted one after six hours", async () => {
      const local = new FakeGateway(LOCAL_URL).script(live("l"));
      const hosted = new FakeGateway(HOSTED_URL).script(live("h"));
      const service = serviceFor({ main: local, remote: hosted });
      await service.discover();
      await service.discover({ provider: "remote" });

      clock.t += 4 * MINUTE;
      expect(service.needsRevalidation("main")).toBe(false);
      clock.t += 2 * MINUTE;
      expect(service.needsRevalidation("main")).toBe(true);
      expect(service.needsRevalidation("remote")).toBe(false);
      clock.t += 6 * HOUR;
      expect(service.needsRevalidation("remote")).toBe(true);
    });
  });

  describe("backoff", () => {
    it("blocks automatic attempts for 30 s, doubling per failure up to 30 min", async () => {
      const gateway = new FakeGateway(HOSTED_URL);
      gateway.script(...Array.from({ length: 12 }, () => fail("502")));
      const service = serviceFor({ main: gateway });
      const waits: number[] = [];

      for (let failures = 1; failures <= 8; failures += 1) {
        await service.refresh("main", "explicit");
        const row = service.statusRows()[0]!;
        waits.push((row.nextRetryAt ?? 0) - clock.t);
        clock.t += waits.at(-1)!;
      }

      expect(waits).toEqual([30, 60, 120, 240, 480, 960, 1800, 1800].map((s) => s * 1000));
    });

    it("skips an automatic attempt inside the backoff and lets an explicit one through", async () => {
      const gateway = new FakeGateway(HOSTED_URL).script(live("m1"), fail("502"), fail("502"));
      const service = serviceFor({ main: gateway });
      await service.discover();
      clock.t += 7 * HOUR;
      await service.refresh("main", "automatic");
      expect(gateway.calls).toBe(2);

      clock.t += 10_000;
      const skipped = await service.refresh("main", "automatic");
      expect(gateway.calls).toBe(2);
      expect(skipped.catalog?.models.map((m) => m.id)).toEqual(["m1"]);
      expect(service.needsRevalidation("main")).toBe(false);

      await service.refresh("main", "explicit");
      expect(gateway.calls).toBe(3);
    });

    it("resets after a success", async () => {
      const gateway = new FakeGateway(HOSTED_URL).script(
        fail("502"),
        fail("502"),
        live("m1"),
        fail("502")
      );
      const service = serviceFor({ main: gateway });
      await service.refresh("main", "explicit");
      await service.refresh("main", "explicit");
      expect(service.statusRows()[0]!.nextRetryAt).toBe(clock.t + 60_000);

      await service.refresh("main", "explicit");
      expect(service.statusRows()[0]).toMatchObject({ state: "ok", nextRetryAt: null });

      await service.refresh("main", "explicit");
      expect(service.statusRows()[0]!.nextRetryAt).toBe(clock.t + 30_000);
    });

    it("retries when the backoff has passed", async () => {
      const gateway = new FakeGateway(HOSTED_URL).script(fail("502"), live("m1"));
      const service = serviceFor({ main: gateway });
      await service.refresh("main", "automatic");
      expect(service.needsRevalidation("main")).toBe(false);

      clock.t += 31_000;
      expect(service.needsRevalidation("main")).toBe(true);
      const outcome = await service.refresh("main", "automatic");
      expect(outcome.catalog?.source).toBe("live");
    });
  });

  describe("a client view opening", () => {
    it("re-lists a self-hosted server that is down past its backoff, at most every 30 s", async () => {
      const local = new FakeGateway(LOCAL_URL).script(
        fail("connection refused"),
        fail("connection refused"),
        live("qwen-local")
      );
      const service = serviceFor({ main: local });
      await service.refresh("main", "automatic");
      await service.revalidateOnOpen(["main"], { automatic: true });
      expect(local.calls).toBe(2);

      clock.t += 10_000;
      await service.revalidateOnOpen(["main"], { automatic: true });
      expect(local.calls).toBe(2);

      clock.t += 30_000;
      await service.revalidateOnOpen(["main"], { automatic: false });
      expect(local.calls).toBe(3);
      expect(service.statusRows().find((row) => row.provider === "main")?.state).toBe("ok");
    });

    it("revalidates a hosted catalog only past its TTL and with automatic refreshes on", async () => {
      const hosted = new FakeGateway(HOSTED_URL).script(live("model-a"), live("model-b"));
      const service = serviceFor({ main: hosted });
      await service.discover();
      await service.revalidateOnOpen(["main"], { automatic: true });
      expect(hosted.calls).toBe(1);

      clock.t += 7 * HOUR;
      await service.revalidateOnOpen(["main"], { automatic: false });
      expect(hosted.calls).toBe(1);
      await service.revalidateOnOpen(["main"], { automatic: true });
      expect(hosted.calls).toBe(2);
    });

    it("leaves a hosted provider that is down to its backoff", async () => {
      const hosted = new FakeGateway(HOSTED_URL).script(fail("timeout"));
      const service = serviceFor({ main: hosted });
      await service.refresh("main", "automatic");
      await service.revalidateOnOpen(["main"], { automatic: true });
      expect(hosted.calls).toBe(1);
    });
  });

  describe("status rows", () => {
    it("always lists the default provider first, unchecked until something is known", () => {
      const service = serviceFor({ main: new FakeGateway(LOCAL_URL) });
      expect(service.statusRows()).toEqual([
        {
          provider: "main",
          isDefault: true,
          state: "unchecked",
          modelCount: 0,
          catalogFetchedAt: null,
          lastCheckedAt: null,
          lastError: null,
          nextRetryAt: null
        }
      ]);
    });

    it("walks ok, stale and unreachable and adds providers that were checked", async () => {
      const gateway = new FakeGateway(HOSTED_URL).script(live("a", "b"), fail("503 unavailable"));
      const other = new FakeGateway(LOCAL_URL).script(live("o"));
      const service = serviceFor({ main: gateway, other });
      await service.discover();
      const fetchedAt = clock.t;

      expect(service.statusRows()[0]).toMatchObject({
        state: "ok",
        modelCount: 2,
        catalogFetchedAt: fetchedAt,
        lastCheckedAt: fetchedAt,
        lastError: null
      });

      clock.t += 7 * HOUR;
      expect(service.statusRows()[0]!.state).toBe("stale");

      await service.refresh("main", "automatic");
      expect(service.statusRows()[0]).toMatchObject({
        state: "unreachable",
        modelCount: 2,
        catalogFetchedAt: fetchedAt,
        lastCheckedAt: clock.t,
        lastError: "503 unavailable",
        nextRetryAt: clock.t + 30_000
      });

      await service.discover({ provider: "other" });
      expect(service.statusRows().map((row) => [row.provider, row.isDefault])).toEqual([
        ["main", true],
        ["other", false]
      ]);
    });

    it("tells live-listing listeners the server address after a live listing only", async () => {
      const gateway = new FakeGateway(LOCAL_URL).script(
        { kind: "throw", message: "connection refused" },
        live("a")
      );
      const service = serviceFor({ main: gateway });
      const seen: string[] = [];
      service.onLiveListing((baseUrl) => seen.push(baseUrl));

      await service.discover().catch(() => undefined);
      expect(seen).toEqual([]);
      clock.t += 1;
      await service.discover();
      expect(seen).toEqual([LOCAL_URL]);
    });

    it("notifies listeners only when a row changed", async () => {
      const gateway = new FakeGateway(HOSTED_URL).script(live("a"), live("a"));
      const service = serviceFor({ main: gateway });
      let notified = 0;
      const stop = service.onChange(() => (notified += 1));

      await service.discover();
      expect(notified).toBe(1);
      clock.t += 1;
      await service.discover();
      expect(notified).toBe(2);
      stop();
      clock.t += 1;
      gateway.script(live("a"));
      await service.discover();
      expect(notified).toBe(2);
    });
  });

  describe("disk cache", () => {
    it("restores models, etag, status and failure info in a new process", async () => {
      const cachePath = cacheFile();
      const gateway = new FakeGateway(HOSTED_URL).script(
        { kind: "live", models: [{ id: "a", object: "model", created: 5 }], etag: '"v1"' },
        fail("503 unavailable")
      );
      const first = serviceFor({ main: gateway }, { cachePath });
      await first.discover();
      await first.refresh("main", "explicit");

      const reborn = new FakeGateway(HOSTED_URL).script(live("a"));
      const second = serviceFor({ main: reborn }, { cachePath });
      expect(second.cachedCatalog()?.models).toEqual([{ id: "a", object: "model", created: 5 }]);
      expect(second.statusRows()[0]).toMatchObject({
        state: "unreachable",
        modelCount: 1,
        lastError: "503 unavailable"
      });

      await second.refresh("main", "explicit");
      expect(reborn.seeds).toEqual([
        { models: [{ id: "a", object: "model", created: 5 }], fetchedAt: clock.t, etag: '"v1"' }
      ]);
    });

    describe("serving descriptors", () => {
      function anthropicDescriptor(contextTokens: number) {
        return parseAnthropicModelServingCatalog(
          {
            data: [
              {
                id: "model-a",
                display_name: "Model A",
                max_input_tokens: contextTokens,
                capabilities: { image_input: { supported: true }, thinking: { supported: true } }
              }
            ]
          },
          "model-a"
        )!;
      }

      /** A first process lists `model-a` and records its descriptor, as a gateway does. */
      async function listedInFirstProcess(baseUrl: string, cachePath: string): Promise<void> {
        recordServingModelDescriptor(baseUrl, anthropicDescriptor(1_000_000));
        const gateway = new FakeGateway(baseUrl).script(live("model-a"));
        await serviceFor({ main: gateway }, { cachePath }).discover();
        resetServingModelDescriptors();
      }

      it("restores a hosted descriptor into the registry in a new process", async () => {
        const cachePath = cacheFile();
        await listedInFirstProcess(HOSTED_URL, cachePath);
        expect(getServingModelDescriptor(HOSTED_URL, "model-a")).toBeUndefined();

        const reborn = serviceFor({ main: new FakeGateway(HOSTED_URL) }, { cachePath });
        expect(reborn.cachedCatalog()?.models[0]?.serving?.contextTokens.value).toBe(1_000_000);

        const restored = getServingModelDescriptor(HOSTED_URL, "model-a");
        expect(restored).toEqual(anthropicDescriptor(1_000_000));
        expect(restored?.capabilities.vision.value).toBe(true);
      });

      it("neither keeps nor restores a local server's descriptor", async () => {
        const cachePath = cacheFile();
        await listedInFirstProcess(LOCAL_URL, cachePath);

        expect(JSON.parse(readFileSync(cachePath, "utf8")).providers.main.models).toEqual([
          { id: "model-a" }
        ]);
        const reborn = serviceFor({ main: new FakeGateway(LOCAL_URL) }, { cachePath });
        expect(reborn.cachedCatalog()?.models[0]?.serving).toBeUndefined();
        expect(getServingModelDescriptor(LOCAL_URL, "model-a")).toBeUndefined();
      });

      it("lets a descriptor recorded live replace the restored one", async () => {
        const cachePath = cacheFile();
        await listedInFirstProcess(HOSTED_URL, cachePath);
        serviceFor({ main: new FakeGateway(HOSTED_URL) }, { cachePath }).cachedCatalog();

        recordServingModelDescriptor(HOSTED_URL, anthropicDescriptor(200_000));
        expect(getServingModelDescriptor(HOSTED_URL, "model-a")?.contextTokens.value).toBe(200_000);
      });

      it("keeps a descriptor already recorded this run over the file's", async () => {
        const cachePath = cacheFile();
        await listedInFirstProcess(HOSTED_URL, cachePath);
        recordServingModelDescriptor(HOSTED_URL, anthropicDescriptor(200_000));

        serviceFor({ main: new FakeGateway(HOSTED_URL) }, { cachePath }).cachedCatalog();
        expect(getServingModelDescriptor(HOSTED_URL, "model-a")?.contextTokens.value).toBe(200_000);
      });

      it("loads a file written before descriptors were stored", () => {
        const cachePath = cacheFile();
        writeFileSync(
          cachePath,
          JSON.stringify({
            schemaVersion: 1,
            providers: {
              main: { baseUrl: HOSTED_URL, models: [{ id: "model-a" }], fetchedAt: clock.t }
            }
          })
        );

        const service = serviceFor({ main: new FakeGateway(HOSTED_URL) }, { cachePath });
        expect(service.cachedCatalog()?.models).toEqual([{ id: "model-a" }]);
        expect(getServingModelDescriptor(HOSTED_URL, "model-a")).toBeUndefined();
      });

      it("never writes credentials next to a descriptor", async () => {
        const cachePath = cacheFile();
        recordServingModelDescriptor(HOSTED_URL, anthropicDescriptor(1_000_000));
        const gateway = new FakeGateway(HOSTED_URL).script({
          kind: "live",
          models: [{ id: "model-a", apiKey: "sk-secret" } as ProviderModel]
        });
        await serviceFor({ main: gateway }, { cachePath }).discover();

        const text = readFileSync(cachePath, "utf8");
        expect(text).toContain("anthropic-models");
        expect(text).not.toContain("sk-secret");
      });
    });

    it("seeds a gateway once, however often it is refreshed", async () => {
      const cachePath = cacheFile();
      const first = serviceFor(
        { main: new FakeGateway(HOSTED_URL).script(live("a")) },
        { cachePath }
      );
      await first.discover();

      const gateway = new FakeGateway(HOSTED_URL).script(live("a"), live("a"));
      const second = serviceFor({ main: gateway }, { cachePath });
      await second.discover();
      await second.discover();

      expect(gateway.seeds).toHaveLength(1);
    });

    it("stores only the declared model fields, never listing extras or credentials", async () => {
      const cachePath = cacheFile();
      const gateway = new FakeGateway(HOSTED_URL).script({
        kind: "live",
        models: [{ id: "a", description: "x".repeat(200), apiKey: "sk-secret" } as ProviderModel]
      });
      await serviceFor({ main: gateway }, { cachePath }).discover();

      const text = readFileSync(cachePath, "utf8");
      expect(text).not.toContain("sk-secret");
      expect(text).not.toContain("description");
      expect(JSON.parse(text).providers.main.models).toEqual([{ id: "a" }]);
    });

    it("treats an unreadable or corrupt file as an empty cache", async () => {
      for (const content of ["{not json", '{"schemaVersion":99,"providers":{}}', "[]", ""]) {
        const cachePath = cacheFile();
        writeFileSync(cachePath, content);
        const service = serviceFor(
          { main: new FakeGateway(HOSTED_URL).script(live("a")) },
          { cachePath }
        );

        expect(service.cachedCatalog()).toBeNull();
        expect(service.statusRows()[0]!.state).toBe("unchecked");
        expect((await service.discover()).models).toEqual([{ id: "a" }]);
        expect(JSON.parse(readFileSync(cachePath, "utf8")).schemaVersion).toBe(1);
      }
    });

    it("treats a catalog listed from another base URL as a miss", async () => {
      const cachePath = cacheFile();
      const first = serviceFor(
        { main: new FakeGateway(HOSTED_URL).script(live("a")) },
        { cachePath }
      );
      await first.discover();

      const moved = new FakeGateway("https://other.example.test/v1").script(live("b"));
      const second = serviceFor({ main: moved }, { cachePath });

      expect(second.cachedCatalog()).toBeNull();
      expect(second.statusRows()).toHaveLength(1);
      expect(second.statusRows()[0]!.state).toBe("unchecked");
      expect(second.needsRevalidation()).toBe(true);
      await second.discover();
      expect(moved.seeds).toEqual([]);
    });
  });
});

describe("ModelDiscoveryService listing for the serving probes", () => {
  beforeEach(() => {
    resetServingModelDescriptors();
    clock.t = 1_700_000_000_000;
  });

  const rich = {
    id: "model-a",
    context_length: 200000,
    reasoning_efforts: ["none", "high"],
    description: "x".repeat(100)
  } as ProviderModel;

  it("hands the live listing over for its exact base URL while it is within its TTL", async () => {
    const gateway = new FakeGateway(HOSTED_URL).script({ kind: "live", models: [rich] });
    const service = serviceFor({ main: gateway });
    expect(service.listingFor(HOSTED_URL)).toBeUndefined();

    await service.discover();

    expect(service.listingFor(HOSTED_URL)?.map((row) => row.id)).toEqual(["model-a"]);
    expect(service.listingFor(`${HOSTED_URL}/`)).toBeDefined();
    expect(service.listingFor("https://other.example.test/v1")).toBeUndefined();
    clock.t += 7 * HOUR;
    expect(service.listingFor(HOSTED_URL)).toBeUndefined();
  });

  it("does not offer a fallback list that never listed live", async () => {
    const gateway = new FakeGateway(HOSTED_URL);
    gateway.knownModelCatalog = () => undefined;
    gateway.listModels = async () => [{ id: "deployment-a" }];
    const service = serviceFor({ main: gateway });
    await service.discover();

    expect(service.listingFor(HOSTED_URL)).toBeUndefined();
  });

  it("restores the probe facts, and nothing else of the row, in a new process", async () => {
    const cachePath = cacheFile();
    await serviceFor(
      { main: new FakeGateway(HOSTED_URL).script({ kind: "live", models: [rich] }) },
      { cachePath }
    ).discover();

    const reborn = serviceFor({ main: new FakeGateway(HOSTED_URL) }, { cachePath });
    expect(reborn.listingFor(HOSTED_URL)).toEqual([
      { id: "model-a", context_length: 200000, reasoning_efforts: ["none", "high"] }
    ]);
    expect(readFileSync(cachePath, "utf8")).not.toContain("description");
  });
});
