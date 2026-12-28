import { writeFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";

import { fetchContextWindow } from "../models/context-window-discovery.js";
import { getServingModelDescriptor } from "../models/serving-model-registry.js";
import type { OpenAICompatibleGateway } from "./openai-compatible-gateway.js";
import { formatProviderError, normalizeProviderError } from "./provider-errors.js";
import type { ChatCompletionChunk, ChatCompletionRequest } from "../models/provider-types.js";
import type { EngineClient } from "../local-engine/engine-client.js";
import { LocalEngineGateway } from "./local-engine-gateway.js";
import { EngineFailureError } from "../local-engine/engine-types.js";
import { LocalEngine } from "../local-engine/local-engine.js";
import type { InstalledModel } from "../local-engine/model-store.js";

const BASE = "http://127.0.0.1:23456/v1";
const ID = "acme/Finch-4B-GGUF:Q4_K_M";
const REQUEST: ChatCompletionRequest = { model: ID, messages: [{ role: "user", content: "Hi" }] };

const MODEL: InstalledModel = {
  id: ID,
  repo: "acme/Finch-4B-GGUF",
  version: { label: "Q4_K_M", files: [{ path: "Finch-4B-Q4_K_M.gguf", size: 10 }], size: 10 },
  dir: "/models/acme/Finch-4B-GGUF",
  root: { kind: "own", dir: "/models" },
  file: "/models/acme/Finch-4B-GGUF/Finch-4B-Q4_K_M.gguf",
  projector: {
    path: "mmproj-F16.gguf",
    size: 1,
    file: "/models/acme/Finch-4B-GGUF/mmproj-F16.gguf"
  },
  header: { architecture: "llama", contextTokens: 65_536 } as InstalledModel["header"]
};

const release = vi.fn();
const acquire = vi.fn();
const line = vi.fn();

function engine(models: InstalledModel[] = [MODEL]): LocalEngine {
  return new LocalEngine({
    client: { home: { baseUrl: () => BASE }, acquire } as unknown as EngineClient,
    program: () => "/engine/llama-server",
    models: () => Promise.resolve(models),
    memory: () => Promise.resolve({ devices: [], budgetMiB: 8_000, totalMiB: 16_000 }),
    line
  });
}

async function* words(): AsyncGenerator<ChatCompletionChunk> {
  await Promise.resolve();
  yield { id: "1", choices: [] } as unknown as ChatCompletionChunk;
  yield { id: "2", choices: [] } as unknown as ChatCompletionChunk;
}

const inner = (stream = words, updateConfig = vi.fn()) =>
  ({ streamChatCompletion: stream, updateConfig }) as unknown as OpenAICompatibleGateway;

beforeEach(() => {
  vi.clearAllMocks();
  acquire.mockResolvedValue({ baseUrl: BASE, release });
  line.mockResolvedValue({
    shortTokens: 16_384,
    short: { modelMiB: 4_000, contextMiB: 1_000, computeMiB: 0 },
    longTokens: 65_536,
    long: { modelMiB: 4_000, contextMiB: 4_000, computeMiB: 0 },
    tableMiB: 0,
    readMiB: 4_000
  });
});

describe("LocalEngineGateway", () => {
  it("lists what is installed without starting or measuring anything", async () => {
    const gateway = new LocalEngineGateway(engine(), undefined, () => inner());
    expect(await gateway.listModels()).toEqual([{ id: ID, ownedBy: "mokun" }]);
    const descriptor = getServingModelDescriptor(BASE, ID);
    expect(descriptor?.capabilities.vision.value).toBe(true);
    expect(descriptor?.displayName.value).toBe("Finch 4B");
    expect(acquire).not.toHaveBeenCalled();
    expect(line).not.toHaveBeenCalled();
  });

  it("knows an unloaded model's conversation length without asking the server", async () => {
    new LocalEngineGateway(engine(), undefined, () => inner());
    const fetchImpl = vi.fn();
    const automatic = await fetchContextWindow(BASE, ID, { fetchImpl });
    expect(automatic?.contextTokens).toBe(61_440);

    const chosen = { models: { [ID]: { contextTokens: 20_000 } } };
    new LocalEngineGateway(engine(), chosen, () => inner());
    expect((await fetchContextWindow(BASE, ID, { fetchImpl }))?.contextTokens).toBe(20_000);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("holds the model while it answers and gives it back when the reader stops", async () => {
    const gateway = new LocalEngineGateway(engine(), undefined, () => inner());
    for await (const _chunk of gateway.streamChatCompletion(REQUEST)) {
      expect(release).not.toHaveBeenCalled();
      break;
    }
    expect(release).toHaveBeenCalledOnce();
    const [launch] = acquire.mock.calls[0]!;
    expect(launch.args).toContain(MODEL.projector!.file);
  });

  it("believes the engine when it opened a shorter conversation than planned", async () => {
    acquire.mockResolvedValue({ baseUrl: BASE, release, contextTokens: 32_768 });
    const gateway = new LocalEngineGateway(engine(), undefined, () => inner());
    for await (const _chunk of gateway.streamChatCompletion(REQUEST));
    expect((await fetchContextWindow(BASE, ID, {}))?.contextTokens).toBe(32_768);
  });

  it("runs and describes the model the way the user set it up", async () => {
    const settings = {
      engineFile: "/own/llama-server",
      models: { [ID]: { temperature: 0.3, images: false, idleMinutes: 5, cacheBits: 8 as const } }
    };
    const stream = vi.fn(words);
    const gateway = new LocalEngineGateway(engine(), settings, () => inner(stream));
    for await (const _chunk of gateway.streamChatCompletion({ ...REQUEST, temperature: 1 }));
    const [launch] = acquire.mock.calls[0]!;
    expect(launch).toMatchObject({ command: "/own/llama-server", idleMs: 300_000 });
    expect(launch.args).not.toContain("--mmproj");
    expect(launch.args.join(" ")).toContain("--cache-type-k q8_0");
    expect((stream.mock.calls as unknown[][])[0]![0]).toMatchObject({ temperature: 0.3 });
    await fetchContextWindow(BASE, ID, {});
    expect(getServingModelDescriptor(BASE, ID)?.capabilities.vision.value).toBe(false);
  });

  it("asks at the address the engine got", async () => {
    const elsewhere = "http://127.0.0.1:23999/v1";
    acquire.mockResolvedValue({ baseUrl: elsewhere, release });
    const updateConfig = vi.fn();
    const gatewayAt = vi.fn(() => inner(words, updateConfig));
    const gateway = new LocalEngineGateway(engine(), undefined, gatewayAt);
    await gateway.listModels();
    gateway.updateConfig({ requestTimeoutMs: 45_000, maxRetries: 4 });
    for await (const _chunk of gateway.streamChatCompletion(REQUEST));
    expect(gatewayAt).toHaveBeenLastCalledWith(elsewhere);
    expect(gateway.getEndpointUrl()).toBe(elsewhere);
    expect(updateConfig).toHaveBeenLastCalledWith({ requestTimeoutMs: 45_000, maxRetries: 4 });
    expect(getServingModelDescriptor(elsewhere, ID)?.displayName.value).toBe("Finch 4B");
  });

  it("treats an existing custom engineFile as available when no bundled binary exists", async () => {
    const dir = makeTempDirSync("mokun-leg-");
    const customEngine = path.join(dir, "llama-server");
    writeFileSync(customEngine, "#!/bin/sh\n");
    const memory = vi.fn(() =>
      Promise.resolve({ devices: [], budgetMiB: 8_000, totalMiB: 16_000 })
    );
    const custom = new LocalEngine({
      client: { home: { baseUrl: () => BASE }, acquire } as unknown as EngineClient,
      program: () => null,
      models: () => Promise.resolve([MODEL]),
      memory,
      line
    });
    const settings = { engineFile: customEngine };
    const gateway = new LocalEngineGateway(custom, settings, () => inner());
    expect(await gateway.ping()).toBe(true);
    expect(await gateway.listModels()).toEqual([{ id: ID, ownedBy: "mokun" }]);
    for await (const _chunk of gateway.streamChatCompletion(REQUEST));
    expect(line).toHaveBeenCalledWith(MODEL, expect.any(Object), customEngine);
    expect(memory).toHaveBeenCalledWith(customEngine);
  });

  it("points at the user's own start options when the engine just ends", async () => {
    const failure = { code: "unknown", detail: "failed to create MTP context" } as const;
    acquire.mockRejectedValue(new EngineFailureError(failure, ID));
    const settings = { models: { [ID]: { startOptions: "--spec-type draft-mtp" } } };
    const failureWith = async (chosen: object | undefined) => {
      const gateway = new LocalEngineGateway(engine(), chosen, () => inner());
      return gateway.createChatCompletion(REQUEST).catch((reason: unknown) => reason);
    };
    expect(formatProviderError(await failureWith(settings))).toContain("expert settings");
    expect(formatProviderError(await failureWith(undefined))).toContain("did not start");
  });

  it("does not start what can never fit into this computer", async () => {
    const settings = { models: { [ID]: { contextTokens: 65_536 } } };
    line.mockResolvedValue({
      shortTokens: 16_384,
      short: { modelMiB: 4_000, contextMiB: 5_000, computeMiB: 0 },
      longTokens: 65_536,
      long: { modelMiB: 4_000, contextMiB: 20_000, computeMiB: 0 },
      tableMiB: 0,
      readMiB: 4_000
    });
    const gateway = new LocalEngineGateway(engine(), settings, () => inner());
    const error = await gateway.createChatCompletion(REQUEST).catch((reason: unknown) => reason);
    expect(formatProviderError(error)).toContain("shorter conversation");
    expect(acquire).not.toHaveBeenCalled();
  });

  it("says what is wrong when the model's file is gone", async () => {
    const gateway = new LocalEngineGateway(engine([]), undefined, () => inner());
    const error = await gateway.createChatCompletion(REQUEST).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(EngineFailureError);
    expect(normalizeProviderError(error).kind).toBe("local_model_failed");
    expect(formatProviderError(error)).toContain("no longer there");
  });
});
