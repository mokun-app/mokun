import { describe, expect, it } from "vitest";

import {
  buildAuthorizeUrl,
  classifyRefreshFailure,
  mintAgentHostId,
  parseTokenResponse,
  ChatgptPlanHttpError
} from "./chatgpt-plan-protocol.js";

const NOW = 1_800_000_000_000;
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

  it("mints a v4 uuid urn as the host id", () => {
    expect(mintAgentHostId()).toMatch(
      /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    );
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
