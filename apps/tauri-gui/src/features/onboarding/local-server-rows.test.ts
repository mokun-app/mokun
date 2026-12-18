import { describe, expect, it } from "vitest";
import type { LocalServer } from "../providers/local-servers.js";
import { foundServer, localRowView, orderLocalServers } from "./local-server-rows.js";

const row = (overrides: Partial<LocalServer>): LocalServer => ({
  kind: "lmstudio",
  name: "LM Studio",
  baseUrl: "http://localhost:1234/v1",
  always: true,
  status: "running",
  models: ["alpha-7b", "beta-13b"],
  ...overrides
});

describe("localRowView", () => {
  it("offers Use with the model count for a running server", () => {
    expect(localRowView(row({}))).toEqual({
      state: "ready",
      detail: "Running · 2 models",
      dot: "success"
    });
  });

  it("names the single model and the context window", () => {
    expect(localRowView(row({ models: ["only-7b"], contextTokens: 32768 })).detail).toBe(
      "Running · only-7b · 32k context"
    );
  });

  it("asks for a model when the server runs without one", () => {
    expect(localRowView(row({ status: "running-no-models", models: [] }))).toEqual({
      state: "needs-model",
      detail: "Running, load a model in LM Studio",
      dot: "warning"
    });
  });

  it("says Not running for a server that does not answer", () => {
    expect(localRowView(row({ status: "not-running", models: [] }))).toEqual({
      state: "down",
      detail: "Not running",
      dot: null
    });
  });
});

describe("orderLocalServers", () => {
  it("puts LM Studio first, Ollama second and keeps the rest in the found order", () => {
    const found = [
      row({ kind: "llamacpp", name: "llama.cpp" }),
      row({ kind: "ollama", name: "Ollama" }),
      row({ kind: "vllm", name: "vLLM" }),
      row({ kind: "lmstudio", name: "LM Studio" })
    ];
    expect(orderLocalServers(found).map((server) => server.kind)).toEqual([
      "lmstudio",
      "ollama",
      "llamacpp",
      "vllm"
    ]);
  });
});

describe("foundServer", () => {
  it("is the first running server with models, LM Studio before the others", () => {
    const ollama = row({ kind: "ollama", name: "Ollama" });
    const lmstudio = row({});
    expect(foundServer([ollama, lmstudio])).toBe(lmstudio);
  });

  it("skips a server that runs without a model or does not answer", () => {
    expect(
      foundServer([
        row({ status: "running-no-models", models: [] }),
        row({ kind: "ollama", name: "Ollama", status: "not-running", models: [] })
      ])
    ).toBeNull();
  });
});
