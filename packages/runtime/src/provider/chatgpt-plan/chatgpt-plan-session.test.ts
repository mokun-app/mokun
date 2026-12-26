import { generateKeyPairSync, sign, type JsonWebKey } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

import { localizeActionResult } from "../../ipc/localized-state.js";
import type {
  ChatgptPlanCredentials,
  ChatgptPlanRegistration
} from "./chatgpt-plan-credentials.js";
import { CHATGPT_PLAN_ISSUER, type FetchLike } from "./chatgpt-plan-protocol.js";
import { ChatgptPlanAuthError, ChatgptPlanSession } from "./chatgpt-plan-session.js";

const b64 = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString("base64url");
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1" } as JsonWebKey;

function idToken(claims: Record<string, unknown>): string {
  const head = b64({ alg: "RS256", kid: "k1" });
  const body = b64({
    iss: CHATGPT_PLAN_ISSUER,
    exp: Math.floor(Date.now() / 1000) + 3600,
    ...claims
  });
  const signature = sign("sha256", Buffer.from(`${head}.${body}`), privateKey);
  return `${head}.${body}.${signature.toString("base64url")}`;
}

const SCOPES = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";

/** A stand-in for auth.openai.com that records every form it is sent. */
function fakeOpenAi(
  options: { subject?: string; scope?: string; refreshError?: string; exchangeError?: string } = {}
) {
  const calls: Array<{ url: string; form: URLSearchParams }> = [];
  let issued = 0;
  let nonceOfAttempt = "";
  const fetchFn: FetchLike = async (url, init) => {
    const reply = (status: number, body: unknown) => ({
      status,
      text: async () => JSON.stringify(body)
    });
    if (url.endsWith("/.well-known/openid-configuration")) {
      return reply(200, {
        jwks_uri: `${CHATGPT_PLAN_ISSUER}/jwks`,
        revocation_endpoint: `${CHATGPT_PLAN_ISSUER}/revoke`
      });
    }
    if (url.endsWith("/jwks")) return reply(200, { keys: [jwk] });
    const form = new URLSearchParams(init.body ?? "");
    calls.push({ url, form });
    if (url.endsWith("/revoke")) return reply(200, {});
    if (form.get("grant_type") === "refresh_token") {
      if (options.refreshError) return reply(400, { error: options.refreshError });
      issued += 1;
      return reply(200, {
        access_token: `access-${issued}`,
        refresh_token: `refresh-${issued}`,
        expires_in: 3600,
        scope: options.scope ?? SCOPES
      });
    }
    if (options.exchangeError) {
      return reply(400, {
        error: options.exchangeError,
        error_description: "The grant is not valid for this account."
      });
    }
    issued += 1;
    return reply(200, {
      access_token: `access-${issued}`,
      refresh_token: `refresh-${issued}`,
      id_token: idToken({
        aud: form.get("client_id"),
        sub: options.subject ?? "user-1",
        email: "pat@example.test",
        nonce: nonceOfAttempt
      }),
      expires_in: 3600,
      scope: options.scope ?? SCOPES
    });
  };
  return {
    fetchFn,
    calls,
    setNonce: (nonce: string) => {
      nonceOfAttempt = nonce;
    }
  };
}

function memoryStore(initial?: ChatgptPlanCredentials) {
  let held = initial;
  return {
    read: async () => held,
    write: async (next: ChatgptPlanCredentials) => {
      held = next;
    },
    get held() {
      return held;
    }
  };
}

/** The browser: opens the authorize URL by answering on the loopback callback. */
function browser(
  openai: ReturnType<typeof fakeOpenAi>,
  onAuthorize?: (params: URLSearchParams) => void,
  answer: (params: URLSearchParams) => string = (params) =>
    `code=the-code&state=${params.get("state")}&client_id=oaiapp_issued`
) {
  const seen: URLSearchParams[] = [];
  const openUrl = (url: string): void => {
    const params = new URL(url).searchParams;
    seen.push(params);
    openai.setNonce(params.get("nonce") ?? "");
    onAuthorize?.(params);
    const redirect = params.get("redirect_uri") ?? "";
    void fetch(`${redirect}?${answer(params)}`);
  };
  return { openUrl, seen };
}

async function settled(session: ChatgptPlanSession) {
  for (let i = 0; i < 100; i += 1) {
    const status = await session.status();
    if (status.state !== "signing_in") return status;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("sign-in never settled");
}

type RegistrationOverrides = {
  [K in keyof ChatgptPlanRegistration]?: ChatgptPlanRegistration[K] | undefined;
};

function signedIn(overrides: RegistrationOverrides = {}): ChatgptPlanCredentials {
  const registration: Record<string, unknown> = {
    clientId: "oaiapp_issued",
    subject: "user-1",
    email: "pat@example.test",
    idToken: "old-id-token",
    tokens: {
      accessToken: "access-0",
      refreshToken: "refresh-0",
      expiresAt: Date.now() + 3_600_000,
      scopes: SCOPES.split(" ")
    },
    savedAt: 1,
    ...overrides
  };
  for (const [key, value] of Object.entries(registration)) {
    if (value === undefined) delete registration[key];
  }
  return {
    agentHostId: "urn:uuid:host",
    registration: registration as unknown as ChatgptPlanRegistration
  };
}

function session(
  openai: ReturnType<typeof fakeOpenAi>,
  store: ReturnType<typeof memoryStore>,
  openUrl: (url: string) => void = () => {}
) {
  return new ChatgptPlanSession({ store, fetch: openai.fetchFn, openUrl, preferredPort: 0 });
}

describe("sign-in", () => {
  it("registers a new account, verifies the ID token and keeps the plan permission", async () => {
    const openai = fakeOpenAi();
    const store = memoryStore();
    const web = browser(openai);
    const chat = session(openai, store, web.openUrl);

    expect((await chat.startSignIn()).state).toBe("signing_in");
    const status = await settled(chat);

    expect(status).toMatchObject({
      state: "signed_in",
      email: "pat@example.test",
      planUsageEnabled: true
    });
    expect(web.seen[0]?.get("client_id")).toBe("dynamic_agent_client");
    const exchange = openai.calls.find(
      (call) => call.form.get("grant_type") === "authorization_code"
    );
    expect(exchange?.form.get("client_id")).toBe("oaiapp_issued");
    expect(exchange?.form.get("code")).toBe("the-code");
    expect(exchange?.form.get("code_verifier")).toBeTruthy();
    expect(exchange?.form.get("redirect_uri")).toBe(web.seen[0]?.get("redirect_uri"));
    expect(exchange?.form.get("resource")).toBe("https://api.openai.com/v1");
    expect(store.held?.agentHostId).toMatch(/^urn:uuid:/);
    expect(store.held?.agentHostId).toBe(web.seen[0]?.get("ext_agent_host_id"));
    expect(store.held?.registration?.clientId).toBe("oaiapp_issued");
    await expect(chat.accessToken()).resolves.toBe("access-1");
  });

  it("ignores a stray callback with a foreign state and finishes on the real one", async () => {
    const openai = fakeOpenAi();
    const web = browser(openai, (params) => {
      void fetch(`${params.get("redirect_uri")}?code=evil&state=guess&client_id=oaiapp_evil`);
    });
    const chat = session(openai, memoryStore(), web.openUrl);
    await chat.startSignIn();
    expect((await settled(chat)).state).toBe("signed_in");
    expect(openai.calls.some((call) => call.form.get("code") === "evil")).toBe(false);
  });

  it("reports a declined sign-in without exchanging anything", async () => {
    const openai = fakeOpenAi();
    const web = browser(
      openai,
      undefined,
      (params) => `error=access_denied&state=${params.get("state")}`
    );
    const chat = session(openai, memoryStore(), web.openUrl);
    await chat.startSignIn();
    const status = await settled(chat);
    expect(status.state).toBe("signed_out");
    expect(status.error).toMatch(/declined/);
    expect(openai.calls).toHaveLength(0);
  });

  it("shows a sign-in failure in the caller's language and keeps the base text for the rest", async () => {
    const openai = fakeOpenAi({ exchangeError: "invalid_grant" });
    const chat = session(openai, memoryStore(), browser(openai).openUrl);
    await chat.startSignIn();
    const status = await settled(chat);
    const base = localizeActionResult("getChatgptPlanStatus", status, "en") as { error: string };
    expect(base.error).toBe(status.error);
    expect(base).not.toHaveProperty("displayPhrases");
    const shown = (["de", "es", "fr", "ja", "zh-Hans"] as const).map(
      (locale) =>
        (localizeActionResult("getChatgptPlanStatus", status, locale) as { error: string }).error
    );
    expect(new Set([status.error, ...shown]).size).toBe(6);
    // The provider's own wording rides along as data in every language.
    for (const text of shown) expect(text).toContain("invalid_grant");
    expect(shown[0]).toMatch(/Anmeldung/);
  });

  it("says why OpenAI refused the code, and what that can mean for the account", async () => {
    const openai = fakeOpenAi({ exchangeError: "invalid_grant" });
    const web = browser(openai);
    const chat = session(openai, memoryStore(), web.openUrl);
    await chat.startSignIn();
    const status = await settled(chat);
    expect(status.state).toBe("signed_out");
    expect(status.error).toContain("(invalid_grant): The grant is not valid for this account.");
    expect(status.error).toMatch(/plan or team does not allow/);
  });

  it("refuses an ID token for another account than the registration", async () => {
    const openai = fakeOpenAi({ subject: "someone-else" });
    const store = memoryStore(signedIn({ tokens: undefined }));
    const web = browser(openai);
    const chat = session(openai, store, web.openUrl);
    await chat.startSignIn();
    const status = await settled(chat);
    expect(status.state).toBe("needs_reauth");
    expect(status.error).toMatch(/different ChatGPT account/);
    expect(store.held?.registration?.subject).toBe("user-1");
  });

  it("signs an expired registration in again on its own client with the hints", async () => {
    const openai = fakeOpenAi();
    const web = browser(openai);
    const chat = session(openai, memoryStore(signedIn({ tokens: undefined })), web.openUrl);
    expect((await chat.status()).state).toBe("needs_reauth");
    await chat.startSignIn();
    await settled(chat);
    expect(web.seen[0]?.get("client_id")).toBe("oaiapp_issued");
    expect(web.seen[0]?.has("agent_name_hint")).toBe(false);
    expect(web.seen[0]?.get("id_token_hint")).toBe("old-id-token");
    expect(web.seen[0]?.get("login_hint")).toBe("pat@example.test");
  });

  it("asks for the declined plan permission again, and says so while it is missing", async () => {
    const openai = fakeOpenAi({ scope: "openid profile email offline_access" });
    const store = memoryStore();
    const web = browser(openai);
    const chat = session(openai, store, web.openUrl);
    await chat.startSignIn();
    const status = await settled(chat);
    expect(status).toMatchObject({ state: "signed_in", planUsageEnabled: false });
    await expect(chat.accessToken()).rejects.toMatchObject({ kind: "plan_usage_disabled" });

    await chat.startSignIn();
    await settled(chat);
    expect(web.seen[1]?.get("prompt")).toBe("consent");
  });

  it("offers the link while it waits, and only opens the browser when asked to", async () => {
    const openai = fakeOpenAi();
    const opened: string[] = [];
    const chat = session(openai, memoryStore(), (url) => opened.push(url));

    const waiting = await chat.startSignIn({ openBrowser: false });
    expect(waiting.state).toBe("signing_in");
    expect(waiting.signInUrl).toMatch(/^https:\/\/auth\.openai\.com\/api\/accounts\/authorize\?/);
    expect(opened).toEqual([]);
    expect((await chat.cancelSignIn()).signInUrl).toBeUndefined();

    await chat.startSignIn();
    expect(opened).toHaveLength(1);
    expect((await chat.status()).signInUrl).toBe(opened[0]);
    await chat.cancelSignIn();
  });

  it("can be cancelled while it waits for the browser", async () => {
    const chat = session(fakeOpenAi(), memoryStore(), () => {});
    await chat.startSignIn();
    expect((await chat.status()).state).toBe("signing_in");
    expect((await chat.cancelSignIn()).state).toBe("signed_out");
  });
});

describe("credential state", () => {
  it("is unknown until the stored session was read, then announces itself", async () => {
    const chat = session(fakeOpenAi(), memoryStore(signedIn()));
    const changed = vi.fn();
    chat.onChange(changed);

    expect(chat.credentialState()).toBeUndefined();
    await chat.status();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(chat.credentialState()).toBe("ok");
  });

  it("tells signed out and a registration without tokens apart", async () => {
    const signedOut = session(fakeOpenAi(), memoryStore());
    await signedOut.status();
    expect(signedOut.credentialState()).toBe("missing");

    const expired = session(fakeOpenAi(), memoryStore(signedIn({ tokens: undefined })));
    await expired.status();
    expect(expired.credentialState()).toBe("expired");
  });

  it("announces the expiry a dead refresh token causes", async () => {
    const chat = session(
      fakeOpenAi({ refreshError: "invalid_grant" }),
      memoryStore(
        signedIn({
          tokens: {
            accessToken: "access-0",
            refreshToken: "refresh-0",
            expiresAt: Date.now() - 1_000,
            scopes: SCOPES.split(" ")
          }
        })
      )
    );
    await chat.status();
    const changed = vi.fn();
    chat.onChange(changed);

    await expect(chat.accessToken()).rejects.toBeInstanceOf(ChatgptPlanAuthError);

    expect(changed).toHaveBeenCalled();
    expect(chat.credentialState()).toBe("expired");
  });
});

describe("access token", () => {
  it("hands out the stored token while it is good", async () => {
    const openai = fakeOpenAi();
    const chat = session(openai, memoryStore(signedIn()));
    await expect(chat.accessToken()).resolves.toBe("access-0");
    expect(openai.calls).toHaveLength(0);
  });

  it("refreshes a dying token once for concurrent callers and stores the rotation first", async () => {
    const openai = fakeOpenAi();
    const store = memoryStore(
      signedIn({
        tokens: {
          accessToken: "access-0",
          refreshToken: "refresh-0",
          expiresAt: Date.now() + 60_000,
          scopes: SCOPES.split(" ")
        }
      })
    );
    const chat = session(openai, store);
    const [a, b] = await Promise.all([chat.accessToken(), chat.accessToken()]);
    expect([a, b]).toEqual(["access-1", "access-1"]);
    const refreshes = openai.calls.filter(
      (call) => call.form.get("grant_type") === "refresh_token"
    );
    expect(refreshes).toHaveLength(1);
    expect(refreshes[0]?.form.get("refresh_token")).toBe("refresh-0");
    expect(refreshes[0]?.form.get("client_id")).toBe("oaiapp_issued");
    expect(store.held?.registration?.tokens?.refreshToken).toBe("refresh-1");
  });

  it("drops the tokens but keeps the registration when the refresh token is dead", async () => {
    const openai = fakeOpenAi({ refreshError: "refresh_token_reused" });
    const store = memoryStore(
      signedIn({
        tokens: {
          accessToken: "access-0",
          refreshToken: "refresh-0",
          expiresAt: Date.now() - 1,
          scopes: SCOPES.split(" ")
        }
      })
    );
    const chat = session(openai, store);
    await expect(chat.accessToken()).rejects.toMatchObject({ kind: "needs_reauth" });
    expect(store.held?.registration?.tokens).toBeUndefined();
    expect(store.held?.registration?.clientId).toBe("oaiapp_issued");
    expect((await chat.status()).state).toBe("needs_reauth");
  });

  it("adopts a newer token another runtime on this machine already stored", async () => {
    const openai = fakeOpenAi({ refreshError: "refresh_token_reused" });
    const stale = signedIn({
      tokens: {
        accessToken: "access-0",
        refreshToken: "refresh-0",
        expiresAt: Date.now() - 1,
        scopes: SCOPES.split(" ")
      }
    });
    const store = memoryStore(stale);
    const chat = session(openai, store);
    await chat.status();
    await store.write(
      signedIn({
        tokens: {
          accessToken: "access-other",
          refreshToken: "refresh-other",
          expiresAt: Date.now() + 3_600_000,
          scopes: SCOPES.split(" ")
        }
      })
    );
    await expect(chat.accessToken()).resolves.toBe("access-other");
    expect(openai.calls).toHaveLength(0);
  });

  it("does not forget the sign-in over a network hiccup", async () => {
    const chat = new ChatgptPlanSession({
      store: memoryStore(
        signedIn({
          tokens: {
            accessToken: "a",
            refreshToken: "r",
            expiresAt: Date.now() - 1,
            scopes: SCOPES.split(" ")
          }
        })
      ),
      fetch: async () => {
        throw new Error("offline");
      },
      openUrl: () => {},
      preferredPort: 0
    });
    const failure = await chat.accessToken().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ChatgptPlanAuthError);
    expect(failure).toMatchObject({ kind: "unavailable" });
    expect((await chat.status()).state).toBe("signed_in");
  });

  it("renews only when the rejected token is still the current one", async () => {
    const openai = fakeOpenAi();
    const chat = session(openai, memoryStore(signedIn()));
    await expect(chat.renewAfterRejection("access-other")).resolves.toBe("access-0");
    await expect(chat.renewAfterRejection("access-0")).resolves.toBe("access-1");
  });
});

describe("sign-out", () => {
  it("revokes the refresh token, forgets the registration and keeps the host id", async () => {
    const openai = fakeOpenAi();
    const store = memoryStore(signedIn());
    const chat = session(openai, store);
    const result = await chat.signOut();
    const revoke = openai.calls.find((call) => call.url.endsWith("/revoke"));
    expect(revoke?.form.get("token")).toBe("refresh-0");
    expect(revoke?.form.get("token_type_hint")).toBe("refresh_token");
    expect(revoke?.form.get("client_id")).toBe("oaiapp_issued");
    expect(result.revoked).toBe(true);
    expect(result.status.state).toBe("signed_out");
    expect(store.held).toEqual({ agentHostId: "urn:uuid:host" });
  });
});

describe("a hung authorization server", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("ends a token renewal instead of blocking every model call", async () => {
    const realTimeout = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => realTimeout(30));
    const hung: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
    const expired = signedIn();
    const tokens = expired.registration?.tokens;
    if (tokens) tokens.expiresAt = Date.now() - 1000;
    const session = new ChatgptPlanSession({
      store: memoryStore(expired),
      fetch: hung,
      openUrl: () => undefined,
      preferredPort: 0
    });
    await expect(session.accessToken()).rejects.toMatchObject({ kind: "unavailable" });
  });
});
