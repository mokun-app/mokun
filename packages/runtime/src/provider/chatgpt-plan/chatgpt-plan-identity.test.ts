import { generateKeyPairSync, sign, type JsonWebKey } from "node:crypto";
import { describe, expect, it } from "vitest";

import { fetchJwks, fetchOidcDocument, verifyIdToken } from "./chatgpt-plan-identity.js";
import { CHATGPT_PLAN_ISSUER } from "./chatgpt-plan-protocol.js";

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
