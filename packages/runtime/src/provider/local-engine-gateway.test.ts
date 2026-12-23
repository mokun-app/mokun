import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchContextWindow } from "../models/context-window-discovery.js";
import { getServingModelDescriptor } from "../models/serving-model-registry.js";
import type { OpenAICompatibleGateway } from "./openai-compatible-gateway.js";
import { formatProviderError, normalizeProviderError } from "./provider-errors.js";
import type { ChatCompletionChunk, ChatCompletionRequest } from "./provider-types.js";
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
  root: "own",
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

const inner = (stream = words) =>
  ({ streamChatCompletion: stream }) as unknown as OpenAICompatibleGateway;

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

  it("asks at the address the engine got", async () => {
    const elsewhere = "http://127.0.0.1:23999/v1";
    acquire.mockResolvedValue({ baseUrl: elsewhere, release });
    const gatewayAt = vi.fn(() => inner());
    const gateway = new LocalEngineGateway(engine(), undefined, gatewayAt);
    for await (const _chunk of gateway.streamChatCompletion(REQUEST));
    expect(gatewayAt).toHaveBeenLastCalledWith(elsewhere);
    expect(gateway.getEndpointUrl()).toBe(elsewhere);
  });

  it("says what is wrong when the model's file is gone", async () => {
    const gateway = new LocalEngineGateway(engine([]), undefined, () => inner());
    const error = await gateway.createChatCompletion(REQUEST).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(EngineFailureError);
    expect(normalizeProviderError(error).kind).toBe("local_model_failed");
    expect(formatProviderError(error)).toContain("no longer there");
  });
});
