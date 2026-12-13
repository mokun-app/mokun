import { describe, expect, it } from "vitest";
import { readLocalServer, readLocalServers } from "./local-servers.js";

const lmStudio = {
  kind: "lmstudio",
  name: "LM Studio",
  baseUrl: "http://localhost:1234/v1",
  always: true,
  status: "running",
  models: ["alpha-7b", "beta-13b"],
  contextTokens: 32768.9,
  configuredProviderId: "lmstudio"
};

describe("readLocalServers", () => {
  it("reads rows in the runtime's order and keeps every known field", () => {
    const rows = readLocalServers({
      servers: [
        lmStudio,
        { kind: "ollama", name: "Ollama", baseUrl: "http://localhost:11434/v1", always: true },
        {
          kind: "vllm",
          name: "vLLM",
          baseUrl: "http://127.0.0.1:8000/v1",
          always: false,
          status: "running-no-models",
          models: []
        }
      ]
    });
    expect(rows.map((row) => row.kind)).toEqual(["lmstudio", "ollama", "vllm"]);
    expect(rows[0]).toEqual({ ...lmStudio, contextTokens: 32768 });
    expect(rows[1]).toMatchObject({ always: true, status: "not-running", models: [] });
    expect(rows[2]?.status).toBe("running-no-models");
  });

  it("skips rows it cannot read and non-always rows that are not running", () => {
    const rows = readLocalServers({
      servers: [
        null,
        "text",
        { kind: "", name: "x", baseUrl: "http://a" },
        { kind: "jan", name: "Jan" },
        { kind: "jan", name: "Jan", baseUrl: "http://127.0.0.1:1337/v1", status: "not-running" },
        { ...lmStudio, models: ["ok", 3, null, ""] }
      ]
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.models).toEqual(["ok"]);
  });

  it("derives a status from the models when the runtime sends an unknown one", () => {
    expect(readLocalServer({ ...lmStudio, status: "starting" })?.status).toBe("running");
    expect(readLocalServer({ ...lmStudio, status: 3, models: [] })?.status).toBe("not-running");
  });

  it("returns an empty list for anything but {servers: []}", () => {
    expect(readLocalServers(undefined)).toEqual([]);
    expect(readLocalServers({ servers: "none" })).toEqual([]);
    expect(readLocalServers([lmStudio])).toEqual([]);
  });
});
