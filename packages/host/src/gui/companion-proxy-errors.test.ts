// What a phone reads through the proxy when the hosting runtime's handler throws.
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";

import { IpcServer } from "@mokun/runtime";

import { createCompanionProxy } from "./companion-proxy.js";

const CHAT = "fedcba9876543210";
const LEASE_TOKEN = "lease-token-for-tests";

const closers: Array<() => void> = [];
afterEach(() => {
  for (const close of closers.splice(0)) close();
});

async function startRuntime(): Promise<number> {
  const deps = {
    store: {
      getState: () => ({ activeModel: "m", messages: [], attachments: [], todos: [] }),
      setState: () => {},
      subscribe: () => () => {}
    },
    agentController: { getToolDiagnostics: () => ({}) },
    workspaceRoot: "/tmp/mokun",
    getAvailableModels: () => [],
    getWorkspaceSummary: () => "",
    getSettings: () => {
      throw new Error("could not read /Volumes/home/ada/Secret Plans/ledger.txt");
    }
  } as never;
  // The loopback listener a phone's calls are forwarded to.
  const server = new IpcServer(deps, 0, { authToken: LEASE_TOKEN, clientAuthTier: "companion" });
  closers.push(() => server.stop());
  return server.start();
}

async function startFront(upstream: number): Promise<number> {
  const proxy = createCompanionProxy({
    allowCodeChats: () => true,
    codeChatIds: () => new Set(),
    chatProjectId: CHAT,
    wakeChat: () => {},
    findLease: (projectId) => ({ port: upstream, token: LEASE_TOKEN, projectId }),
    probe: async () => ({ ok: true, compatible: true })
  });
  const front = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://front.invalid");
    const phone = { kind: "device", id: "d1", name: "Test iPhone" } as const;
    void proxy.http(req, res, url, phone, { answerAction: async () => {} });
  });
  closers.push(() => {
    front.closeAllConnections();
    front.close();
  });
  await new Promise<void>((resolve) => front.listen(0, "127.0.0.1", resolve));
  return (front.address() as AddressInfo).port;
}

describe("an error of the hosting runtime through the phone proxy", () => {
  it("reaches the phone without the location it named", async () => {
    const port = await startFront(await startRuntime());
    const response = await fetch(`http://127.0.0.1:${port}/api/action`, {
      method: "POST",
      body: JSON.stringify({ id: "1", method: "getSettings" })
    });
    const answer = await response.text();
    expect(response.status).toBe(500);
    expect(answer).toContain("could not read …");
    expect(answer).not.toContain("ledger");
  });
});
