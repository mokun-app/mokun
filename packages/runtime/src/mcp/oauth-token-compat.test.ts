import { describe, expect, it } from "vitest";

import { normalizeTokenErrorBody, withTokenResponseCompat } from "./oauth-token-compat.js";

const tokenInit: RequestInit = {
  method: "POST",
  body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: "x" })
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });
}

describe("token response compat", () => {
  it("turns a 200 Slack-style error into a 400 with a standard code", async () => {
    const fetchFn = withTokenResponseCompat(async () =>
      json({ ok: false, error: "token_revoked" })
    );
    const response = await fetchFn("https://auth.example.com/token", tokenInit);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "invalid_grant" });
  });

  it("maps a GitHub-style 200 error without access_token", () => {
    expect(normalizeTokenErrorBody(200, { error: "bad_refresh_token" })).toEqual({
      status: 400,
      body: { error: "invalid_grant", error_description: "Provider error: bad_refresh_token" }
    });
  });

  it("maps vendor codes on real error statuses and keeps standard ones untouched", () => {
    expect(
      normalizeTokenErrorBody(401, { error: "incorrect_client_credentials" })?.body.error
    ).toBe("invalid_client");
    expect(normalizeTokenErrorBody(400, { error: "invalid_grant" })).toBeNull();
    expect(normalizeTokenErrorBody(200, { access_token: "a", token_type: "bearer" })).toBeNull();
  });

  it("leaves non-token requests and successful token responses alone", async () => {
    const ok = json({ access_token: "a", token_type: "bearer" });
    const fetchFn = withTokenResponseCompat(async () => ok);
    expect(await fetchFn("https://auth.example.com/token", tokenInit)).toBe(ok);
    const meta = json({ error: "token_revoked" });
    const plain = withTokenResponseCompat(async () => meta);
    expect(await plain("https://auth.example.com/.well-known/x")).toBe(meta);
  });
});
