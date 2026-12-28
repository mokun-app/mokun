import http from "node:http";
import type { AddressInfo } from "node:net";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { SavedStates } from "../local-engine/saved-states.js";
import { WarmStart, type WarmStartRequest } from "./local-engine-warm-start.js";

const KEY = "invented-key";
const model = {
  owner: { modelFile: "/models/finch.gguf", made: "engine 1" },
  bytesPerToken: 1,
  mostBytes: 10_000
};
const SHARED = "a".repeat(1_500);

const servers: http.Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

/** The engine's slot calls with one token per character; `savedTokens` overrides what a save reports. */
async function engine(
  options: {
    savedTokens?: number;
    refuseRestore?: boolean;
    busyRestore?: number;
    dropRead?: boolean;
  } = {}
) {
  const dir = path.join(makeTempDirSync("mokun-ws-"), "states");
  const states = new SavedStates(dir, () => Promise.resolve(1_000_000));
  const calls: string[] = [];
  let held = 0;
  const answer = (url: string, body: Record<string, unknown>): unknown => {
    if (url === "/apply-template") {
      const messages = body.messages as { role: string; content: string }[];
      return { prompt: messages.map(({ role, content }) => `<${role}>${content}`).join("") };
    }
    if (url === "/tokenize") {
      return { tokens: [...(body.content as string)].map((letter) => letter.charCodeAt(0)) };
    }
    const file = body.filename as string;
    if (url.endsWith("save")) {
      states.prepare();
      writeFileSync(path.join(dir, file), "state");
      calls.push("save");
      return { n_saved: options.savedTokens ?? held };
    }
    calls.push("restore");
    return { n_restored: 5 };
  };
  const server = http.createServer((request, response) => {
    let text = "";
    request.on("data", (chunk) => (text += String(chunk)));
    request.on("end", () => {
      if (request.headers.authorization !== `Bearer ${KEY}`)
        return void response.writeHead(401).end();
      if (request.method === "GET" && request.url === "/slots") {
        response.writeHead(200, { "content-type": "application/json" });
        return void response.end(JSON.stringify([{ id: 0, is_processing: false }]));
      }
      const body = JSON.parse(text) as Record<string, unknown>;
      if (request.url === "/completion") {
        held = (body.prompt as number[]).length;
        calls.push(`read ${held}`);
        response.writeHead(200, { "content-type": "text/event-stream" });
        const progress = { total: held, cache: 0, processed: held / 2, time_ms: 2_000 };
        const event = {
          index: 0,
          content: "",
          tokens: [0],
          stop: false,
          prompt_progress: progress
        };
        response.write(`data: ${JSON.stringify(event)}\n\n`);
        if (options.dropRead) return void response.end();
        const last = { index: 0, content: "", tokens: [], stop: true, stop_type: "limit" };
        return void response.end(`data: ${JSON.stringify(last)}\n\n`);
      }
      if (options.busyRestore && request.url?.endsWith("restore")) {
        response.writeHead(options.busyRestore, { "content-type": "application/json" });
        return void response.end(JSON.stringify({ error: "slot is processing" }));
      }
      const refused = options.refuseRestore && request.url?.endsWith("restore");
      response.writeHead(refused ? 400 : 200, { "content-type": "application/json" });
      response.end(JSON.stringify(refused ? { error: "x" } : answer(request.url!, body)));
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  const request = (sessionId: string, id = "run 1", shared = SHARED): WarmStartRequest => ({
    engine: { id, baseUrl, apiKey: KEY },
    model,
    sessionId,
    body: () =>
      JSON.stringify({
        messages: [
          { role: "system", content: shared },
          { role: "user", content: `about ${sessionId}` }
        ]
      }),
    telemetry: undefined,
    signal: undefined
  });
  return { states, calls, request };
}

const HEAD_TOKENS = `<system>${SHARED}<user>`.length;

describe("WarmStart", () => {
  it("reads and saves the shared beginning once, and loads it after the engine started again", async () => {
    const { states, calls, request } = await engine();
    const warm = new WarmStart(states);
    const onPromptProgress = vi.fn();
    await warm.before({ ...request("s1"), telemetry: { onPromptProgress } });
    expect(calls).toEqual([`read ${HEAD_TOKENS}`, "save"]);
    expect(onPromptProgress).toHaveBeenCalledWith(0.5);

    // The same chat, and another one that opens with the same text: the engine knows it.
    await warm.before(request("s1"));
    await warm.before(request("s2"));
    expect(calls).toHaveLength(2);

    calls.length = 0;
    await warm.before(request("s3", "run 2"));
    expect(calls).toEqual(["read 1", "restore"]);
  });

  it("saves nothing when the reading broke off", async () => {
    const { states, calls, request } = await engine({ dropRead: true });
    await new WarmStart(states).before(request("s1"));
    expect(calls).toEqual([`read ${HEAD_TOKENS}`]);
  });

  it("prefers the conversation the engine held when it stopped", async () => {
    const { states, calls, request } = await engine();
    states.prepare();
    writeFileSync(path.join(states.dir, states.chat("s1", model.owner)), "state");
    await new WarmStart(states).before(request("s1"));
    expect(calls).toEqual(["read 1", "restore"]);
  });

  it("does not keep a beginning another request got into", async () => {
    const { states, calls, request } = await engine({ savedTokens: HEAD_TOKENS + 40 });
    await new WarmStart(states).before(request("s1"));
    expect(calls).toEqual([`read ${HEAD_TOKENS}`, "save"]);
    expect(states.bytes()).toBe(0);
  });

  it("replaces a state the engine does not take", async () => {
    const { states, calls, request } = await engine({ refuseRestore: true });
    const chat = states.chat("s1", model.owner);
    states.prepare();
    writeFileSync(path.join(states.dir, chat), "state");
    await new WarmStart(states).before(request("s1"));
    expect(states.has(chat)).toBe(false);
    expect(calls).toEqual(["read 1", `read ${HEAD_TOKENS}`, "save"]);
  });

  it("keeps a saved state when restore fails because the slot is busy", async () => {
    const { states, request } = await engine({ busyRestore: 503 });
    const chat = states.chat("s1", model.owner);
    states.prepare();
    writeFileSync(path.join(states.dir, chat), "state");
    await new WarmStart(states).before(request("s1"));
    expect(states.has(chat)).toBe(true);
  });

  it("retries warm-start on a later turn after an aborted attempt", async () => {
    const { states, calls, request } = await engine();
    const warm = new WarmStart(states);
    const signal = AbortSignal.abort(new Error("stopped"));
    await expect(warm.before({ ...request("s1"), signal })).rejects.toThrow("stopped");
    await warm.before(request("s1"));
    expect(calls).toEqual([`read ${HEAD_TOKENS}`, "save"]);
  });

  it("leaves a short beginning and a full disk alone", async () => {
    const { calls, request, states } = await engine();
    await new WarmStart(states).before(request("s1", "run 1", "short"));
    const full = new SavedStates(states.dir, () => Promise.resolve(0));
    await new WarmStart(full).before(request("s1"));
    expect(calls).toEqual([]);
  });

  it("lets the request go out when the engine does not answer, and stops with its caller", async () => {
    const { states, request } = await engine();
    const gone = { ...request("s1"), engine: { ...request("s1").engine, apiKey: "wrong" } };
    await expect(new WarmStart(states).before(gone)).resolves.toBeUndefined();
    const signal = AbortSignal.abort(new Error("stopped"));
    await expect(new WarmStart(states).before({ ...request("s1"), signal })).rejects.toThrow(
      "stopped"
    );
  });
});
