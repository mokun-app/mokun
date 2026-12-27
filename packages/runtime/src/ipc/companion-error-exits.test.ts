// Every exit of an error sentence to a phone, fed with an invented location of the computer.
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";

import { createIpcActionRouter } from "./action-router.js";
import { markCompanionResponse } from "./companion-error-text.js";
import { serveSpeechModelManifest } from "./speech-model-route.js";
import { IpcServer } from "./ipc-server.js";
import { companionMethodsFor, type CompanionSurface } from "./method-risk-map.js";
import { IPC_PARAM_SHAPES } from "./param-shapes/index.js";
import type { ParamKind } from "./param-shapes/types.js";
import type { IpcMethod } from "./protocol.js";

const SECRET_PATH = "/Volumes/home/ada/Secret Plans/ledger.txt";
const THROWN = `could not read ${SECRET_PATH}`;
const TOKEN = "exit-token";
const SURFACES: readonly CompanionSurface[] = ["chat", "code"];

const servers: IpcServer[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.stop();
});

const fail = (): never => {
  throw new Error(THROWN);
};

async function start(clientAuthTier: "local" | "companion", failing = true) {
  const deps = {
    store: {
      getState: () => ({
        activeModel: "test-model",
        messages: [],
        attachments: [],
        todos: [],
        sessionId: "s1"
      }),
      setState: () => {},
      subscribe: () => () => {}
    },
    agentController: { getToolDiagnostics: () => ({}) },
    docsyncController: {},
    selectionStore: {},
    gateway: {},
    workspaceRoot: "/tmp/mokun",
    getAvailableModels: () => [],
    getWorkspaceSummary: () => "",
    ...(failing ? { getSettings: fail, getBrowserPane: fail } : {})
  } as never;
  const server = new IpcServer(deps, 0, { authToken: TOKEN, clientAuthTier });
  servers.push(server);
  return { server, port: await server.start() };
}

async function call(port: number, path: string, body?: unknown): Promise<string> {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    headers: { "x-mokun-token": TOKEN },
    ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) })
  });
  return await response.text();
}

async function errorFrame(tier: "local" | "companion"): Promise<string> {
  const { server, port } = await start(tier, false);
  const ws = new WebSocket(`ws://127.0.0.1:${port}/`, { headers: { "x-mokun-token": TOKEN } });
  const frame = new Promise<string>((resolve) =>
    ws.on("message", (data: Buffer) => {
      const text = data.toString();
      if (text.includes('"runtimeError"')) resolve(text);
    })
  );
  await new Promise((resolve) => ws.on("open", resolve));
  server.broadcastError("provider", THROWN);
  const received = await frame;
  ws.close();
  return received;
}

const ACTION = { id: "1", method: "getSettings" };
const FRAME_ROUTE = "/api/browser-pane/frame";

describe("an error sentence that names a location of the computer", () => {
  it.each([
    ["the action answer", (port: number) => call(port, "/api/action", ACTION)],
    ["a route of its own", (port: number) => call(port, FRAME_ROUTE)]
  ])("is cut from the path on in %s to a phone and whole to a local client", async (_name, ask) => {
    const phone = await ask((await start("companion")).port);
    expect(phone).toContain("could not read …");
    expect(phone).not.toContain("ledger");
    expect(await ask((await start("local")).port)).toContain(SECRET_PATH);
  });

  it("is cut in a file route that fails on the file system", async () => {
    const written: string[] = [];
    const response = {
      setHeader: () => {},
      writeHead: () => {},
      end: (body: string) => written.push(body)
    } as never;
    markCompanionResponse(response);
    await serveSpeechModelManifest({ manifest: async () => fail() } as never, response);
    expect(written).toEqual([JSON.stringify({ error: "could not read …" })]);
  });

  it("is cut in the socket's error frame", async () => {
    const phone = await errorFrame("companion");
    expect(phone).toContain("could not read …");
    expect(phone).not.toContain("ledger");
    expect(await errorFrame("local")).toContain(SECRET_PATH);
  });
});

function sample(kind: ParamKind): unknown {
  if (Array.isArray(kind)) return kind[0];
  const samples: Record<string, unknown> = {
    string: "x",
    id: "x",
    number: 1,
    int: 1,
    boolean: true,
    object: {},
    array: [],
    any: "x"
  };
  return samples[kind as string];
}

/** The required params of a method, plus what the phone tier demands of it. */
function phoneParams(method: string, surface: CompanionSurface): Record<string, unknown> {
  const shape = IPC_PARAM_SHAPES[method as IpcMethod] ?? {};
  const params = Object.fromEntries(
    Object.entries(shape)
      .filter(([key]) => !key.endsWith("?"))
      .map(([key, kind]) => [key, sample(kind)])
  );
  if (method === "attach") return { data: "eA==", filename: "a.txt" };
  if (method === "talkStart" || method === "speechSynthesize") {
    return { ...params, output: "text" };
  }
  if (method === "createSession" && surface === "code") return { projectId: "p1" };
  return params;
}

async function refusedAnswer(
  method: string,
  surface: CompanionSurface,
  clientAuthTier: "local" | "companion"
): Promise<{ answer: unknown; reached: boolean }> {
  let reached = false;
  const refusal = { success: false, code: "nope", reason: "not_found", error: THROWN };
  const router = createIpcActionRouter(
    {
      deps: {
        store: { getState: () => ({ sessionId: "s1" }) },
        companionSurface: surface
      } as never,
      clientAuthTier,
      broadcastState: () => {},
      broadcastSessionListUpdated: () => {},
      resolveMemoryWorkspaceHash: () => ""
    },
    [
      {
        name: "refusing",
        handle: async () => {
          reached = true;
          return { handled: true, result: refusal };
        }
      }
    ]
  );
  const answer = await router
    .execute(method, phoneParams(method, surface))
    .catch((error: unknown) => String(error));
  return { answer, reached };
}

describe("a refused result of a phone-allowed method", () => {
  it("keeps its code and reason and no location, for every method of both surfaces", async () => {
    const unreached = new Set<string>();
    for (const surface of SURFACES) {
      for (const method of companionMethodsFor(surface)) {
        // Answered before the router: the device leaving.
        if (method === "revokeOwnDevice") continue;
        const { answer, reached } = await refusedAnswer(method, surface, "companion");
        expect(JSON.stringify(answer), method).not.toContain("ledger");
        if (!reached) unreached.add(method);
        // A display projection (MCP servers) keeps only its own fields, the refusal's none.
        else if (method !== "listMcpServers") {
          expect(answer, method).toMatchObject({ code: "nope", reason: "not_found" });
        }
      }
    }
    // These are refused before any handler: they answer an ask nobody raised here.
    expect([...unreached].sort()).toMatchInlineSnapshot(`
      [
        "addAllowedCommands",
        "allowMcpTools",
      ]
    `);
  });

  it("is whole for a local client", async () => {
    const { answer } = await refusedAnswer("renameSession", "chat", "local");
    expect(answer).toMatchObject({ error: THROWN });
  });
});
