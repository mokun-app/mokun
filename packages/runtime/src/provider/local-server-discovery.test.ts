import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

import { KNOWN_LOCAL_SERVERS, type KnownLocalServer } from "./known-local-servers.js";
import { discoverLocalServers } from "./local-server-discovery.js";
import { PROVIDER_REGISTRY } from "../models/provider-registry.js";

type Handler = (url: string) => { status?: number; body: unknown } | undefined;

const servers: http.Server[] = [];

async function listen(handler: Handler): Promise<string> {
  const server = http.createServer((req, res) => {
    const reply = handler(req.url ?? "");
    res.statusCode = reply?.status ?? (reply ? 200 : 404);
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(reply?.body ?? {}));
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
}

async function closedUrl(): Promise<string> {
  const url = await listen(() => undefined);
  const server = servers.pop()!;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return url;
}

function listing(models: Array<Record<string, unknown>>): Handler {
  return (url) => (url === "/v1/models" ? { body: { object: "list", data: models } } : undefined);
}

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve())))
  );
});

const lmstudio = (baseUrl: string): KnownLocalServer => ({
  kind: "lmstudio",
  name: "LM Studio",
  baseUrl,
  always: true,
  identify: "port",
  provider: { id: "lmstudio" }
});
const ollama = (baseUrl: string): KnownLocalServer => ({
  kind: "ollama",
  name: "Ollama",
  baseUrl,
  always: true,
  identify: "port",
  provider: { id: "ollama" }
});
const optional = (kind: string, name: string, baseUrl: string): KnownLocalServer => ({
  kind,
  name,
  baseUrl,
  identify: "port"
});

describe("discoverLocalServers", () => {
  it("keeps the always rows when nothing runs and hides every optional server", async () => {
    const table = [
      lmstudio(await closedUrl()),
      ollama(await closedUrl()),
      optional("vllm", "vLLM", await closedUrl())
    ];
    const rows = await discoverLocalServers({ table });
    expect(rows.map((row) => [row.kind, row.status, row.always])).toEqual([
      ["lmstudio", "not-running", true],
      ["ollama", "not-running", true]
    ]);
    expect(rows[0]).toMatchObject({ models: [], configuredProviderId: "lmstudio" });
  });

  it("lists an optional server only while it answers, with its models and context", async () => {
    const up = await listen(listing([{ id: "qwen", object: "model", max_model_len: 32768 }]));
    const empty = await listen(listing([]));
    const rows = await discoverLocalServers({
      table: [
        lmstudio(await closedUrl()),
        optional("vllm", "vLLM", up),
        optional("jan", "Jan", empty),
        optional("gpt4all", "GPT4All", await closedUrl())
      ]
    });
    expect(rows.map((row) => [row.kind, row.status])).toEqual([
      ["lmstudio", "not-running"],
      ["vllm", "running"],
      ["jan", "running-no-models"]
    ]);
    expect(rows[1]).toMatchObject({ name: "vLLM", models: ["qwen"], contextTokens: 32768 });
    expect(rows[1]).not.toHaveProperty("configuredProviderId");
  });

  it("treats a non-listing answer, an error status and a redirect as not running", async () => {
    const html = await listen((url) => (url === "/v1/models" ? { body: "<html>" } : undefined));
    const denied = await listen(() => ({ status: 500, body: {} }));
    const moved = await listen(() => ({ status: 302, body: {} }));
    const rows = await discoverLocalServers({
      table: [
        optional("a", "A", html),
        optional("b", "B", denied),
        optional("c", "C", moved),
        lmstudio(await closedUrl())
      ]
    });
    expect(rows.map((row) => row.kind)).toEqual(["lmstudio"]);
  });

  it("never probes a non-loopback address", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}"));
    const rows = await discoverLocalServers({
      table: [
        lmstudio("http://192.168.1.20:1234/v1"),
        optional("remote", "Remote", "https://example.com/v1")
      ],
      fetchImpl: fetchImpl as unknown as typeof fetch
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "lmstudio", status: "not-running" });
  });

  it("keeps a configured remote LM Studio URL out of the probe and the provider mapping", async () => {
    const local = await listen(listing([{ id: "m" }]));
    const rows = await discoverLocalServers({
      table: [lmstudio(local)],
      settings: { lmStudioBaseUrl: "http://10.0.0.5:1234/v1" } as never
    });
    expect(rows[0]).toMatchObject({ baseUrl: local, status: "running" });
    expect(rows[0]).not.toHaveProperty("configuredProviderId");
  });

  it("probes the loopback URL a catalog provider is configured with", async () => {
    const moved = await listen(listing([{ id: "m" }]));
    const rows = await discoverLocalServers({
      table: [ollama(await closedUrl())],
      settings: { ollamaBaseUrl: moved } as never
    });
    expect(rows[0]).toMatchObject({
      kind: "ollama",
      baseUrl: moved,
      status: "running",
      configuredProviderId: "ollama"
    });
  });

  describe("a saved provider address is not proof of the server kind", () => {
    const lmStudioNative: Handler = (url) => {
      if (url === "/v1/models") return { body: { data: [{ id: "model-a" }, { id: "model-b" }] } };
      if (url === "/api/v0/models") {
        return { body: { data: [{ id: "model-a", type: "llm", arch: "qwen3", state: "loaded" }] } };
      }
      return undefined;
    };

    it("reports an Ollama provider saved on the LM Studio address as not running", async () => {
      const lmStudioUrl = await listen(lmStudioNative);
      const ollamaDefault = await closedUrl();
      const rows = await discoverLocalServers({
        table: [lmstudio(await closedUrl()), ollama(ollamaDefault)],
        settings: { lmStudioBaseUrl: lmStudioUrl, ollamaBaseUrl: lmStudioUrl } as never
      });
      expect(rows.map((row) => [row.kind, row.status, row.baseUrl, row.models])).toEqual([
        ["lmstudio", "running", lmStudioUrl, ["model-a", "model-b"]],
        ["ollama", "not-running", ollamaDefault, []]
      ]);
      expect(rows[1]).not.toHaveProperty("configuredProviderId");
    });

    it("finds a real Ollama on its default address when the saved address belongs to LM Studio", async () => {
      const lmStudioUrl = await listen(lmStudioNative);
      const realOllama = await listen((url) =>
        url === "/v1/models"
          ? { body: { data: [{ id: "llama-x" }] } }
          : url === "/api/version"
            ? { body: { version: "0.9.0" } }
            : undefined
      );
      const rows = await discoverLocalServers({
        table: [ollama(realOllama)],
        settings: { ollamaBaseUrl: lmStudioUrl } as never
      });
      expect(rows[0]).toMatchObject({ kind: "ollama", baseUrl: realOllama, models: ["llama-x"] });
    });

    it("keeps a moved provider whose server answers its own native API", async () => {
      const moved = await listen((url) =>
        url === "/v1/models"
          ? { body: { data: [{ id: "llama-x" }] } }
          : url === "/api/version"
            ? { body: { version: "0.9.0" } }
            : undefined
      );
      const rows = await discoverLocalServers({
        table: [ollama(await closedUrl())],
        settings: { ollamaBaseUrl: moved } as never
      });
      expect(rows[0]).toMatchObject({
        kind: "ollama",
        baseUrl: moved,
        status: "running",
        configuredProviderId: "ollama"
      });
    });
  });

  describe("a server behind an API key", () => {
    async function guarded(key: string): Promise<{ url: string; seen: string[] }> {
      const seen: string[] = [];
      const server = http.createServer((req, res) => {
        seen.push(`${req.url} ${req.headers.authorization ?? "-"}`);
        const ok = req.headers.authorization === `Bearer ${key}`;
        res.statusCode = ok ? 200 : 401;
        res.setHeader("content-type", "application/json");
        res.end(
          JSON.stringify(
            ok
              ? req.url === "/props"
                ? { default_generation_settings: { n_ctx: 4096 } }
                : { data: [{ id: "m" }] }
              : { error: "unauthorized" }
          )
        );
      });
      servers.push(server);
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, seen };
    }
    const llama = (baseUrl: string): KnownLocalServer => ({
      kind: "llamacpp",
      name: "llama.cpp",
      baseUrl,
      identify: "evidence",
      ownedBy: ["llamacpp"],
      props: true,
      provider: { id: "llamacpp" }
    });

    it("probes with the key of the catalog provider that points at it", async () => {
      const { url, seen } = await guarded("llama-key-synthetic");
      const rows = await discoverLocalServers({
        table: [llama(url)],
        settings: {
          providerBaseUrls: { llamacpp: url },
          providerApiKeys: { llamacpp: "llama-key-synthetic" }
        } as never
      });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        kind: "llamacpp",
        status: "running",
        configuredProviderId: "llamacpp"
      });
      expect(seen).toEqual([
        "/v1/models Bearer llama-key-synthetic",
        "/props Bearer llama-key-synthetic"
      ]);
    });

    it("sends no Authorization header without a key, and the server then reads as not running", async () => {
      const { url, seen } = await guarded("llama-key-synthetic");
      const rows = await discoverLocalServers({
        table: [llama(url), lmstudio(url)],
        settings: { providerBaseUrls: { llamacpp: url }, lmStudioBaseUrl: url } as never
      });
      expect(seen).toEqual(["/v1/models -"]);
      expect(rows.map((row) => [row.kind, row.status])).toEqual([["lmstudio", "not-running"]]);
    });

    it("probes LM Studio with its own key", async () => {
      const { url, seen } = await guarded("lm-key-synthetic");
      const rows = await discoverLocalServers({
        table: [lmstudio(url)],
        settings: {
          lmStudioBaseUrl: url,
          providerApiKeys: { lmstudio: "lm-key-synthetic" }
        } as never
      });
      expect(rows[0]).toMatchObject({ status: "running", models: ["m"] });
      expect(seen).toEqual(["/v1/models Bearer lm-key-synthetic"]);
    });

    it("never sends a key to a configured remote address", async () => {
      const fetchImpl = vi.fn(async () => new Response("{}"));
      await discoverLocalServers({
        table: [lmstudio("http://localhost:1234/v1")],
        settings: {
          lmStudioBaseUrl: "http://10.0.0.5:1234/v1",
          providerApiKeys: { lmstudio: "lm-key-synthetic" }
        } as never,
        fetchImpl: fetchImpl as unknown as typeof fetch
      });
      for (const call of fetchImpl.mock.calls as unknown as Array<[string, RequestInit]>) {
        expect(JSON.stringify(call[1].headers)).not.toContain("lm-key-synthetic");
      }
    });
  });

  describe("a port several servers share", () => {
    const shared = (baseUrl: string): KnownLocalServer[] => [
      {
        kind: "llamacpp",
        name: "llama.cpp",
        baseUrl,
        identify: "evidence",
        ownedBy: ["llamacpp"],
        props: true
      },
      optional("llamafile", "llamafile", baseUrl),
      optional("localai", "LocalAI", baseUrl)
    ];

    it("probes the URL once and names llama.cpp from the listing's owner", async () => {
      const hits: string[] = [];
      const url = await listen((path) => {
        hits.push(path);
        return listing([{ id: "m", owned_by: "llamacpp" }])(path);
      });
      const rows = await discoverLocalServers({ table: shared(url) });
      expect(rows.map((row) => row.kind)).toEqual(["llamacpp"]);
      expect(hits).toEqual(["/v1/models"]);
    });

    it("names llama.cpp from its native /props when the listing is silent", async () => {
      const url = await listen((path) =>
        path === "/props"
          ? { body: { default_generation_settings: { n_ctx: 4096 } } }
          : listing([{ id: "m" }])(path)
      );
      const rows = await discoverLocalServers({ table: shared(url) });
      expect(rows.map((row) => row.name)).toEqual(["llama.cpp"]);
    });

    it("falls back to a generic row naming the port when nothing identifies it", async () => {
      const url = await listen(listing([{ id: "m", owned_by: "someone" }]));
      const rows = await discoverLocalServers({ table: shared(url) });
      const port = new URL(url).port;
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        kind: "openai-compatible",
        name: `Local server (:${port})`,
        always: false,
        models: ["m"]
      });
    });

    it("lets an always row own a URL it shares with an optional server", async () => {
      const url = await listen(listing([{ id: "m" }]));
      const rows = await discoverLocalServers({
        table: [lmstudio(url), optional("splash", "Splash", url)]
      });
      expect(rows.map((row) => row.kind)).toEqual(["lmstudio"]);
    });
  });

  describe("a server that names itself", () => {
    /** The shipped table answered by one synthetic server at `at`; every other address refuses. */
    async function discoverShipped(
      at: string,
      owner: string | undefined,
      options: { props?: boolean; settings?: object } = {}
    ) {
      const fetchImpl = vi.fn(async (url: string) => {
        if (url === `${at}/v1/models`) {
          return Response.json({ data: [{ id: "m", ...(owner ? { owned_by: owner } : {}) }] });
        }
        if (options.props && url === `${at}/props`) {
          return Response.json({ default_generation_settings: { n_ctx: 4096 } });
        }
        throw new TypeError("fetch failed");
      });
      const rows = await discoverLocalServers({
        fetchImpl: fetchImpl as unknown as typeof fetch,
        ...(options.settings ? { settings: options.settings as never } : {})
      });
      return rows.filter((row) => !row.always);
    }

    it.each([
      ["splash", "http://127.0.0.1:8000", "Splash"],
      ["splash", "http://127.0.0.1:1235", "Splash"],
      ["vllm", "http://127.0.0.1:8000", "vLLM"],
      ["llamacpp", "http://127.0.0.1:9931", "llama.cpp"],
      ["llamacpp", "http://127.0.0.1:8080", "llama.cpp"],
      ["llamacpp", "http://127.0.0.1:5000", "llama.cpp"]
    ])("is found as %s at %s", async (owner, at, name) => {
      const rows = await discoverShipped(at, owner);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ kind: owner, name, baseUrl: `${at}/v1`, models: ["m"] });
    });

    it.each([
      ["basalt", "Basalt"],
      ["ninfer", "NInfer"],
      ["someone", "Local server (:8080)"]
    ])("%s is not taken for llama.cpp although it answers /props", async (owner, name) => {
      const rows = await discoverShipped("http://127.0.0.1:8080", owner, { props: true });
      expect(rows.map((row) => row.name)).toEqual([name]);
    });

    it("leaves a nameless server on a port vLLM and Splash share generic", async () => {
      const rows = await discoverShipped("http://127.0.0.1:8000", undefined);
      expect(rows.map((row) => row.name)).toEqual(["Local server (:8000)"]);
    });

    it("maps llama.cpp's current port to its provider only once the provider points there", async () => {
      const at = "http://127.0.0.1:9931";
      const [found] = await discoverShipped(at, "llamacpp", { settings: {} });
      expect(found).not.toHaveProperty("configuredProviderId");
      const [saved] = await discoverShipped(at, "llamacpp", {
        settings: { providerBaseUrls: { llamacpp: `${at}/v1` } }
      });
      expect(saved?.configuredProviderId).toBe("llamacpp");
    });

    it("sends the provider's key to its own address, not to the other default", async () => {
      const seen = new Map<string, string | undefined>();
      const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
        seen.set(url, new Headers(init?.headers).get("authorization") ?? undefined);
        throw new TypeError("fetch failed");
      });
      await discoverLocalServers({
        fetchImpl: fetchImpl as unknown as typeof fetch,
        settings: { providerApiKeys: { llamacpp: "llama-key-synthetic" } } as never
      });
      expect(seen.get("http://127.0.0.1:8080/v1/models")).toBe("Bearer llama-key-synthetic");
      expect(seen.has("http://127.0.0.1:9931/v1/models")).toBe(true);
      expect(seen.get("http://127.0.0.1:9931/v1/models")).toBeUndefined();
    });
  });

  describe("configuredProviderId", () => {
    it("maps a found server to the custom provider already pointing at its URL", async () => {
      const url = await listen(listing([{ id: "m" }]));
      const slotUrl = `${url.replace("127.0.0.1", "localhost")}/`;
      const rows = await discoverLocalServers({
        table: [optional("vllm", "vLLM", url)],
        settings: { customProviders: [{ id: "mine", name: "Mine", baseUrl: slotUrl }] } as never
      });
      expect(rows[0]?.configuredProviderId).toBe("custom:mine");
    });

    it("maps the legacy default slot to the plain custom provider", async () => {
      const url = await listen(listing([{ id: "m" }]));
      const rows = await discoverLocalServers({
        table: [optional("vllm", "vLLM", url)],
        settings: { customProviders: [{ id: "default", name: "Custom", baseUrl: url }] } as never
      });
      expect(rows[0]?.configuredProviderId).toBe("custom");
    });
  });
});

describe("KNOWN_LOCAL_SERVERS", () => {
  it("lists exactly LM Studio and Ollama as always, at the catalog defaults", () => {
    const always = KNOWN_LOCAL_SERVERS.filter((entry) => entry.always);
    expect(always.map((entry) => entry.kind)).toEqual(["lmstudio", "ollama"]);
    expect(always[0]?.baseUrl).toBe(PROVIDER_REGISTRY.lmstudio.defaultBaseUrl);
    expect(always[1]?.baseUrl).toBe(PROVIDER_REGISTRY.ollama.defaultBaseUrl);
  });

  it("serves llama.cpp as its catalog provider, found by evidence and never always listed", () => {
    const llama = KNOWN_LOCAL_SERVERS.find((entry) => entry.kind === "llamacpp");
    expect(llama).toMatchObject({ provider: { id: "llamacpp" }, props: true });
    expect(llama?.always).toBeUndefined();
    expect(llama?.baseUrl).toBe(PROVIDER_REGISTRY.llamacpp.defaultBaseUrl);
  });

  it("targets only loopback addresses and one entry per kind", () => {
    for (const url of KNOWN_LOCAL_SERVERS.flatMap((entry) => [
      entry.baseUrl,
      ...(entry.alsoAt ?? [])
    ])) {
      expect(new URL(url).hostname).toMatch(/^(127\.0\.0\.1|localhost)$/);
    }
    const kinds = KNOWN_LOCAL_SERVERS.map((entry) => entry.kind);
    expect(new Set(kinds).size).toBe(kinds.length);
  });
});
