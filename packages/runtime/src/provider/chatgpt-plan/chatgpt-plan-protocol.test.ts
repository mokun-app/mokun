import { createHash, generateKeyPairSync, sign, type JsonWebKey } from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  CHATGPT_PLAN_ISSUER,
  buildAuthorizeUrl,
  fetchJwks,
  fetchOidcDocument,
  classifyRefreshFailure,
  createPkcePair,
  mintAgentHostId,
  parseAuthorizeCallback,
  parseTokenResponse,
  verifyIdToken,
  ChatgptPlanHttpError
} from "./chatgpt-plan-protocol.js";

const b64 = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString("base64url");

function rsaSigner(kid = "k1") {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid, alg: "RS256" } as JsonWebKey;
  const token = (claims: Record<string, unknown>, alg = "RS256"): string => {
    const head = b64({ alg, kid, typ: "JWT" });
    const body = b64(claims);
    const signature = sign("sha256", Buffer.from(`${head}.${body}`), privateKey);
    return `${head}.${body}.${signature.toString("base64url")}`;
  };
  return { jwk, token };
}

const NOW = 1_800_000_000_000;
const goodClaims = {
  iss: CHATGPT_PLAN_ISSUER,
  aud: "oaiapp_test",
  sub: "user-1",
  email: "pat@example.test",
  nonce: "n-1",
  exp: NOW / 1000 + 3600
};

describe("authorize request", () => {
  const base = {
    agentHostId: "urn:uuid:11111111-1111-4111-8111-111111111111",
    redirectUri: "http://127.0.0.1:1455/auth/callback",
    state: "s",
    nonce: "n",
    codeChallenge: "c"
  };

  it("registers a new account with the dynamic client and names the app", () => {
    const params = new URL(buildAuthorizeUrl(base)).searchParams;
    expect(params.get("client_id")).toBe("dynamic_agent_client");
    expect(params.get("agent_name_hint")).toBe("Mokun");
    expect(params.get("ext_agent_host_id")).toBe(base.agentHostId);
    expect(params.get("resource")).toBe("https://api.openai.com/v1");
    expect(params.get("code_challenge_method")).toBe("S256");
    expect(params.get("scope")?.split(" ")).toEqual(
      expect.arrayContaining([
        "openid",
        "offline_access",
        "resource.invoke",
        "chatgpt.tokens.use.direct"
      ])
    );
    expect(params.has("prompt")).toBe(false);
  });

  it("re-signs a known account on its issued client, without the name, with hints", () => {
    const params = new URL(
      buildAuthorizeUrl({
        ...base,
        clientId: "oaiapp_known",
        idTokenHint: "hint.jwt",
        loginHint: "pat@example.test",
        forceConsent: true
      })
    ).searchParams;
    expect(params.get("client_id")).toBe("oaiapp_known");
    expect(params.has("agent_name_hint")).toBe(false);
    expect(params.get("id_token_hint")).toBe("hint.jwt");
    expect(params.get("login_hint")).toBe("pat@example.test");
    expect(params.get("prompt")).toBe("consent");
  });

  it("derives the PKCE challenge as the unpadded base64url SHA-256 of the verifier", () => {
    const { verifier, challenge } = createPkcePair();
    expect(challenge).toBe(createHash("sha256").update(verifier).digest("base64url"));
    expect(challenge).not.toContain("=");
  });

  it("mints a v4 uuid urn as the host id", () => {
    expect(mintAgentHostId()).toMatch(
      /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    );
  });
});

describe("callback", () => {
  it("accepts a code with its state and the issued client id", () => {
    const query = new URLSearchParams("code=abc&state=s1&client_id=oaiapp_x&scope=openid+email");
    expect(parseAuthorizeCallback(query, "s1")).toEqual({
      kind: "code",
      code: "abc",
      clientId: "oaiapp_x",
      scope: "openid email"
    });
  });

  it("rejects a foreign state before looking at anything else", () => {
    const query = new URLSearchParams("code=abc&state=other");
    expect(parseAuthorizeCallback(query, "s1")).toEqual({ kind: "error", error: "state_mismatch" });
    expect(parseAuthorizeCallback(new URLSearchParams("code=abc"), "s1")).toEqual({
      kind: "error",
      error: "state_mismatch"
    });
  });

  it("reports an OAuth error of the matching attempt", () => {
    const query = new URLSearchParams("error=access_denied&state=s1");
    expect(parseAuthorizeCallback(query, "s1")).toEqual({ kind: "error", error: "access_denied" });
  });
});

describe("token response", () => {
  it("computes expiry and splits the granted scopes", () => {
    const tokens = parseTokenResponse(
      {
        access_token: "a",
        refresh_token: "r",
        id_token: "i",
        expires_in: 3600,
        scope: "openid email"
      },
      NOW
    );
    expect(tokens).toEqual({
      accessToken: "a",
      refreshToken: "r",
      idToken: "i",
      expiresAt: NOW + 3_600_000,
      scopes: ["openid", "email"]
    });
  });

  it("keeps what a refresh leaves out, and refuses an incomplete first response", () => {
    const previous = { refreshToken: "r0", idToken: "i0", scopes: ["openid"] };
    expect(parseTokenResponse({ access_token: "a2", expires_in: 60 }, NOW, previous)).toMatchObject(
      {
        refreshToken: "r0",
        idToken: "i0",
        scopes: ["openid"]
      }
    );
    expect(() => parseTokenResponse({ access_token: "a", expires_in: 60 }, NOW)).toThrow(
      /refresh_token/
    );
    expect(() => parseTokenResponse({ refresh_token: "r", expires_in: 60 }, NOW)).toThrow(
      /access_token/
    );
  });

  it("tells a dead refresh token from a client fault and a hiccup", () => {
    expect(classifyRefreshFailure(new ChatgptPlanHttpError(400, "invalid_grant", ""))).toBe(
      "reauthorize"
    );
    expect(classifyRefreshFailure(new ChatgptPlanHttpError(400, "refresh_token_reused", ""))).toBe(
      "reauthorize"
    );
    expect(classifyRefreshFailure(new ChatgptPlanHttpError(401, "invalid_client", ""))).toBe(
      "client"
    );
    expect(classifyRefreshFailure(new ChatgptPlanHttpError(503, undefined, ""))).toBe("transient");
    expect(classifyRefreshFailure(new Error("socket hang up"))).toBe("transient");
  });
});

describe("ID token", () => {
  const { jwk, token } = rsaSigner();
  const args = { keys: [jwk], clientId: "oaiapp_test", nonce: "n-1", now: NOW };

  it("verifies signature, issuer, audience, expiry and nonce, and yields the identity", () => {
    expect(verifyIdToken(token(goodClaims), args)).toEqual({
      subject: "user-1",
      email: "pat@example.test"
    });
  });

  it("refuses each way it can be wrong", () => {
    expect(() => verifyIdToken(token({ ...goodClaims, aud: "someone-else" }), args)).toThrow(
      /another client/
    );
    expect(() => verifyIdToken(token({ ...goodClaims, iss: "https://evil.test" }), args)).toThrow(
      /issuer/
    );
    expect(() => verifyIdToken(token({ ...goodClaims, nonce: "replayed" }), args)).toThrow(/nonce/);
    expect(() => verifyIdToken(token({ ...goodClaims, exp: NOW / 1000 - 3600 }), args)).toThrow(
      /expired/
    );
    const other = rsaSigner();
    expect(() => verifyIdToken(other.token(goodClaims), args)).toThrow(/signature/);
    expect(() => verifyIdToken(token(goodClaims, "none"), args)).toThrow(/algorithm/);
    expect(() => verifyIdToken("a.b", args)).toThrow(/malformed/);
  });
});

describe("a non-JSON error page", () => {
  const htmlPage = async (status: number) => ({
    status,
    text: async () => "<html>Bad Gateway</html>"
  });

  it("surfaces the typed HTTP error from discovery and the key fetch", async () => {
    await expect(fetchOidcDocument(() => htmlPage(502))).rejects.toMatchObject({
      name: "ChatgptPlanHttpError",
      status: 502
    });
    await expect(fetchJwks(() => htmlPage(503), "https://keys.example.test")).rejects.toMatchObject(
      {
        name: "ChatgptPlanHttpError",
        status: 503
      }
    );
  });
});
