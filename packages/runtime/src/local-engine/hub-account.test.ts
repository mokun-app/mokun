import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { makeTempDir } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createMemorySecretStore } from "../utils/os-secret-store.js";
import { SealedRecordFile } from "../utils/sealed-record-file.js";
import {
  HUB_CALLBACK_PATH,
  HUB_CLIENT_ID,
  HubAccount,
  withHubAccess,
  type HubSignIn
} from "./hub-account.js";
import { HUB_ORIGIN, type HubFetch } from "./hub-library.js";

const HOUR = 3_600_000;
const SIGNED_IN: HubSignIn = {
  name: "alice",
  accessToken: "token-0",
  refreshToken: "refresh-0",
  expiresAt: Date.now() + HOUR
};

function memoryStore(held?: HubSignIn, keeps = true) {
  const store = {
    held,
    canKeep: () => keeps,
    read: async () => store.held,
    write: async (next: HubSignIn) => void (store.held = next),
    remove: async () => void (store.held = undefined)
  };
  return store;
}

/** Hugging Face's sign-in server; it writes down every form it is sent. */
function fakeHub(answer: { token?: number; body?: Record<string, unknown> } = {}) {
  const forms: Array<{ endpoint: string; form: URLSearchParams }> = [];
  let issued = 0;
  const fetch: HubFetch = async (url, init) => {
    if (url === `${HUB_ORIGIN}/oauth/userinfo`) {
      const bearer = new Headers(init?.headers).get("authorization");
      return Response.json(
        bearer === `Bearer token-${issued}` ? { sub: "1", preferred_username: "alice" } : {}
      );
    }
    const endpoint = url.slice(`${HUB_ORIGIN}/oauth/`.length);
    forms.push({ endpoint, form: new URLSearchParams(String(init?.body)) });
    if (endpoint === "revoke") return new Response(null, { status: 200 });
    if (answer.token) return Response.json({ error: "invalid_grant" }, { status: answer.token });
    issued += 1;
    return Response.json({
      access_token: `token-${issued}`,
      refresh_token: `refresh-${issued}`,
      expires_in: 28_800,
      ...answer.body
    });
  };
  return { fetch, forms };
}

/** A browser that comes back with this query. */
const browser =
  (query: (asked: URLSearchParams) => string, seen: URL[] = []) =>
  (address: string) => {
    const url = new URL(address);
    seen.push(url);
    const asked = url.searchParams;
    void fetch(`${asked.get("redirect_uri")}?${query(asked)}`).then((page) => page.text());
  };
const agrees = (asked: URLSearchParams) => `code=the-code&state=${asked.get("state")}`;

const settled = (account: HubAccount) =>
  vi.waitFor(() => expect(account.status().state).not.toBe("signing-in"));

const servers: Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

describe("HubAccount", () => {
  it("signs in with the browser and keeps the account", async () => {
    const hub = fakeHub();
    const store = memoryStore();
    const seen: URL[] = [];
    const account = new HubAccount({ store, fetch: hub.fetch, openUrl: browser(agrees, seen) });
    account.signIn();
    expect(account.status()).toEqual({ state: "signing-in" });
    await settled(account);

    expect(account.status()).toEqual({ state: "signed-in", name: "alice" });
    expect(store.held).toMatchObject({ accessToken: "token-1", refreshToken: "refresh-1" });
    const asked = seen[0]!.searchParams;
    expect(seen[0]!.origin + seen[0]!.pathname).toBe(`${HUB_ORIGIN}/oauth/authorize`);
    expect(asked.get("scope")).toBe("openid profile gated-repos");
    const { form } = hub.forms[0]!;
    expect(form.get("client_id")).toBe(HUB_CLIENT_ID);
    expect(form.get("redirect_uri")).toBe(asked.get("redirect_uri"));
    expect(form.get("code_verifier")).toBeTruthy();
    expect(asked.has("code_verifier")).toBe(false);
  });

  it("says who ended an attempt, and nothing when it was the user here", async () => {
    const declined = new HubAccount({
      store: memoryStore(),
      openUrl: browser((asked) => `error=access_denied&state=${asked.get("state")}`)
    });
    declined.signIn();
    await settled(declined);
    expect(declined.status()).toEqual({ state: "signed-out", failure: "declined" });

    const cancelled = new HubAccount({ store: memoryStore(), openUrl: () => undefined });
    cancelled.signIn();
    await cancelled.cancelSignIn();
    expect(cancelled.status()).toEqual({ state: "signed-out" });
  });

  it("does not start where the sign-in could not be kept", () => {
    const openUrl = vi.fn();
    const account = new HubAccount({ store: memoryStore(undefined, false), openUrl });
    account.signIn();
    expect(account.status()).toEqual({ state: "signed-out", failure: "no-safe-place" });
    expect(openUrl).not.toHaveBeenCalled();
  });

  it("renews a token before it ends, once for all who ask", async () => {
    const hub = fakeHub();
    const store = memoryStore({ ...SIGNED_IN, expiresAt: Date.now() + 1_000 });
    const account = new HubAccount({ store, fetch: hub.fetch });
    const tokens = await Promise.all([account.accessToken(), account.accessToken()]);
    expect(tokens).toEqual(["token-1", "token-1"]);
    expect(hub.forms.map(({ form }) => form.get("refresh_token"))).toEqual(["refresh-0"]);
    expect(store.held).toMatchObject({ name: "alice", refreshToken: "refresh-1" });
  });

  it("takes the token another process renewed instead of ending the sign-in", async () => {
    const store = memoryStore(SIGNED_IN);
    const account = new HubAccount({
      store,
      fetch: async () => {
        store.held = { ...SIGNED_IN, accessToken: "token-other", refreshToken: "refresh-other" };
        return Response.json({ error: "invalid_grant" }, { status: 400 });
      }
    });
    await account.load();
    await expect(account.renew("token-0")).resolves.toBe("token-other");
    expect(account.status().state).toBe("signed-in");
  });

  it("ends a sign-in Hugging Face no longer takes, but not over a lost connection", async () => {
    const store = memoryStore(SIGNED_IN);
    const offline = new HubAccount({
      store,
      fetch: async () => {
        throw new Error("offline");
      }
    });
    await offline.load();
    await expect(offline.renew("token-0")).rejects.toThrow("offline");
    expect(store.held).toBe(SIGNED_IN);

    const account = new HubAccount({ store, fetch: fakeHub({ token: 400 }).fetch });
    await account.load();
    await expect(account.renew("token-0")).resolves.toBeUndefined();
    expect(account.status()).toEqual({ state: "signed-out", failure: "expired" });
    expect(store.held).toBeUndefined();
  });

  it("signs out here even when Hugging Face does not answer", async () => {
    const hub = fakeHub();
    const store = memoryStore(SIGNED_IN);
    await new HubAccount({ store, fetch: hub.fetch }).signOut();
    expect(hub.forms.map(({ endpoint, form }) => [endpoint, form.get("token")])).toEqual([
      ["revoke", "refresh-0"]
    ]);
    store.held = SIGNED_IN;
    const offline = new HubAccount({
      store,
      fetch: async () => {
        throw new Error("offline");
      }
    });
    await offline.signOut();
    expect(store.held).toBeUndefined();
    expect(offline.status()).toEqual({ state: "signed-out" });
  });

  it("leaves no readable token on the disk", async () => {
    const file = path.join(await makeTempDir("mokun-hub-account-"), "hugging-face.json");
    const secrets = createMemorySecretStore();
    const store = new SealedRecordFile<HubSignIn>({
      file,
      label: "test",
      keyAccount: "test-key",
      secretStore: () => secrets,
      parse: (value) => value as HubSignIn
    });
    await store.write(SIGNED_IN);
    expect(await readFile(file, "utf8")).not.toMatch(/token-0|refresh-0/);
    await expect(store.read()).resolves.toEqual(SIGNED_IN);
  });
});

describe("withHubAccess", () => {
  const account = (over: Partial<Parameters<typeof withHubAccess>[0]> = {}) => ({
    accessToken: async () => "token-0" as string | undefined,
    renew: async () => undefined as string | undefined,
    ...over
  });

  it("shows the token to the hub, never to the server that delivers the file", async () => {
    const seen: Array<[string, string | undefined]> = [];
    const listen = async (name: string, redirectTo?: string) => {
      const server = createServer((req, res) => {
        seen.push([name, req.headers.authorization]);
        if (redirectTo) res.writeHead(302, { location: redirectTo });
        res.end("weights");
      });
      servers.push(server);
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    };
    const delivery = await listen("delivery");
    const hub = await listen("hub", `${delivery}/file`);
    const ask = withHubAccess(account(), (url, init) => fetch(url.replace(HUB_ORIGIN, hub), init));

    const file = await ask(`${HUB_ORIGIN}/acme/finch/resolve/c0ffee/a.gguf`, {
      headers: { range: "bytes=4-" }
    });
    expect(await file.text()).toBe("weights");
    expect(seen).toEqual([
      ["hub", "Bearer token-0"],
      ["delivery", undefined]
    ]);
  });

  it("asks other addresses without it", async () => {
    const plain = vi.fn<HubFetch>(async () => new Response("ok"));
    await withHubAccess(account(), plain)("https://huggingface.co.example.test/x", {});
    expect(plain).toHaveBeenCalledWith("https://huggingface.co.example.test/x", {});
  });

  it("tries once more with a renewed token, and only for a refused one", async () => {
    const statuses: Record<string, number> = { "Bearer token-0": 401, "Bearer token-1": 200 };
    const hub = vi.fn<HubFetch>(async (_url, init) => {
      const bearer = new Headers(init?.headers).get("authorization") ?? "";
      return new Response(null, { status: statuses[bearer] ?? 500 });
    });
    const renew = vi.fn(async () => "token-1");
    expect((await withHubAccess(account({ renew }), hub)(`${HUB_ORIGIN}/a`)).status).toBe(200);

    statuses["Bearer token-0"] = 403;
    expect((await withHubAccess(account({ renew }), hub)(`${HUB_ORIGIN}/a`)).status).toBe(403);
    expect(renew).toHaveBeenCalledTimes(1);
  });
});

it("asks as the client the website describes", async () => {
  const published = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../../../marketing/mokun_website/oauth/client.json"
  );
  const client = JSON.parse(await readFile(published, "utf8")) as Record<string, unknown>;
  expect(client.client_id).toBe(HUB_CLIENT_ID);
  expect(client.redirect_uris).toEqual([`http://127.0.0.1${HUB_CALLBACK_PATH}`]);
  expect(client.token_endpoint_auth_method).toBe("none");
});
