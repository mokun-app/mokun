import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  createPkcePair,
  parseAuthorizeCallback,
  SignInWaitEnded,
  startCallbackServer
} from "./oauth-loopback.js";

it("derives the PKCE challenge as the unpadded base64url SHA-256 of the verifier", () => {
  const { verifier, challenge } = createPkcePair();
  expect(challenge).toBe(createHash("sha256").update(verifier).digest("base64url"));
  expect(challenge).not.toContain("=");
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

describe("loopback listener", () => {
  const options = { port: 0, path: "/callback", connected: "Finch is connected." };

  it("waits for its own attempt and says so in the browser", async () => {
    const server = await startCallbackServer(options);
    const waiting = server.waitForCallback("s1", 5_000);
    expect((await fetch(`${server.redirectUri}?code=abc&state=other`)).status).toBe(400);
    expect((await fetch(new URL("/elsewhere", server.redirectUri))).status).toBe(404);
    const page = await fetch(`${server.redirectUri}?code=abc&state=s1`);
    expect(await page.text()).toContain("Finch is connected.");
    await expect(waiting).resolves.toEqual({ kind: "code", code: "abc" });
    server.close();
  });

  it("tells a wait that ran out from one that was ended here", async () => {
    const server = await startCallbackServer(options);
    await expect(server.waitForCallback("s1", 1)).rejects.toMatchObject({ reason: "timed_out" });
    const waiting = server.waitForCallback("s2", 5_000);
    server.close();
    await expect(waiting).rejects.toBeInstanceOf(SignInWaitEnded);
    await expect(waiting).rejects.toMatchObject({ reason: "cancelled" });
  });
});
