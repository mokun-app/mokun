import type { BrowserContext, Page, Response } from "playwright";
import { describe, expect, it, vi } from "vitest";

import { BrowserPaneHttpAuth, servedChallenge } from "./browser-pane-http-auth.js";
import { BrowserPanePrompts } from "./browser-pane-prompts.js";

describe("servedChallenge", () => {
  it("reads the served scheme and realm, Basic first, and nothing of Negotiate", () => {
    expect(servedChallenge('Basic realm="Staff area"')).toEqual({
      scheme: "basic",
      realm: "Staff area"
    });
    expect(servedChallenge('Digest realm="d", nonce="n"\nBasic realm="b\\"x"')).toEqual({
      scheme: "basic",
      realm: 'b"x'
    });
    expect(servedChallenge('Digest realm="d", qop="auth"')).toEqual({
      scheme: "digest",
      realm: "d"
    });
    expect(servedChallenge("Negotiate, NTLM")).toEqual({ scheme: "ntlm", realm: "" });
    expect(servedChallenge("NTLM")).toEqual({ scheme: "ntlm", realm: "" });
    expect(servedChallenge("Basic")).toEqual({ scheme: "basic", realm: "" });
    expect(servedChallenge("Negotiate")).toBeUndefined();
    expect(servedChallenge('Bearer realm="api"')).toBeUndefined();
    expect(servedChallenge(undefined)).toBeUndefined();
  });

  it("cuts a long realm and strips control characters", () => {
    const realm = servedChallenge(`Basic realm="a\u0007b${"x".repeat(300)}"`)?.realm;
    expect(realm?.length).toBeLessThanOrEqual(121);
    expect(realm).not.toMatch(/\u0007/);
  });
});

/** A 401 response of `owner` (a frame) in `page`. */
function challenge(
  url: string,
  page: Page,
  owner: object,
  headers: Record<string, string>
): Response {
  return {
    status: () => 401,
    url: () => url,
    headers: () => headers,
    request: () => ({
      isNavigationRequest: () => true,
      frame: () => Object.assign(owner, { page: () => page })
    })
  } as unknown as Response;
}

describe("BrowserPaneHttpAuth", () => {
  it("opens one auth prompt for a main-frame 401, keeps the sign-in for that origin only", async () => {
    const prompts = new BrowserPanePrompts(() => undefined);
    const goto = vi.fn(async () => null);
    const frame = {};
    const page = {
      mainFrame: () => frame,
      isClosed: () => false,
      url: () => "https://intranet.test/admin",
      goto
    } as unknown as Page;
    const auth = new BrowserPaneHttpAuth(() => prompts);
    const real = challenge("https://intranet.test/admin", page, frame, {
      "www-authenticate": 'Basic realm="Staff"'
    });
    auth.watch(real);
    auth.watch(real);
    const prompt = prompts.find(page, "auth");
    expect(prompt).toMatchObject({ kind: "auth", site: "intranet.test", realm: "Staff" });
    expect(auth.headersFor("https://intranet.test/x", () => ({}))).toBeUndefined();

    await prompts.answer(prompt!.id, { accept: true, username: "mira", password: "pw" });
    const expected = `Basic ${Buffer.from("mira:pw").toString("base64")}`;
    expect(auth.headersFor("https://intranet.test/x", () => ({ accept: "*/*" }))).toEqual({
      accept: "*/*",
      authorization: expected
    });
    expect(auth.headersFor("https://intranet.test:8443/x", () => ({}))).toBeUndefined();
    expect(auth.headersFor("https://other.test/x", () => ({}))).toBeUndefined();
    expect(auth.headersFor("http://intranet.test/x", () => ({}))).toBeUndefined();
    expect(
      auth.headersFor("https://intranet.test/x", () => ({ Authorization: "Bearer t" }))
    ).toBeUndefined();
    expect(goto).toHaveBeenCalledWith("https://intranet.test/admin", expect.anything());

    auth.reset();
    expect(auth.headersFor("https://intranet.test/x", () => ({}))).toBeUndefined();
  });

  it("ignores a cancelled prompt, unserved schemes and sub-frame 401s", async () => {
    const prompts = new BrowserPanePrompts(() => undefined);
    const frame = {};
    const page = {
      mainFrame: () => frame,
      isClosed: () => false,
      url: () => "",
      goto: vi.fn()
    } as unknown as Page;
    const auth = new BrowserPaneHttpAuth(() => prompts);
    const make = (headers: Record<string, string>, owner: object): Response =>
      challenge("https://a.test/", page, owner, headers);
    auth.watch(make({ "www-authenticate": "Negotiate" }, frame));
    auth.watch(make({ "www-authenticate": 'Basic realm="x"' }, {}));
    expect(prompts.find(page, "auth")).toBeNull();
    auth.watch(make({ "www-authenticate": 'Basic realm="x"' }, frame));
    const prompt = prompts.find(page, "auth");
    await prompts.answer(prompt!.id, { accept: false });
    expect(auth.headersFor("https://a.test/", () => ({}))).toBeUndefined();
  });

  it("hands a Digest sign-in to the context for its origin only and drops it on reset", async () => {
    const prompts = new BrowserPanePrompts(() => undefined);
    const frame = {};
    const page = {
      mainFrame: () => frame,
      isClosed: () => false,
      url: () => "https://intranet.test/a",
      goto: vi.fn(async () => null)
    } as unknown as Page;
    const setHTTPCredentials = vi.fn(async () => undefined);
    const auth = new BrowserPaneHttpAuth(() => prompts);
    auth.attach({ setHTTPCredentials } as unknown as BrowserContext);
    auth.watch(
      challenge("https://intranet.test/a", page, frame, {
        "www-authenticate": 'Digest realm="Staff", nonce="n"'
      })
    );
    const prompt = prompts.find(page, "auth");
    expect(prompt).toMatchObject({ scheme: "digest", realm: "Staff" });
    await prompts.answer(prompt!.id, { accept: true, username: "mira", password: "pw" });
    expect(setHTTPCredentials).toHaveBeenLastCalledWith([
      { origin: "https://intranet.test", username: "mira", password: "pw" }
    ]);
    expect(auth.isBrowserAnswered("https://intranet.test/b")).toBe(true);
    expect(auth.isBrowserAnswered("https://other.test/b")).toBe(false);
    expect(auth.headersFor("https://intranet.test/b", () => ({}))).toBeUndefined();
    auth.reset();
    expect(auth.isBrowserAnswered("https://intranet.test/b")).toBe(false);
    expect(setHTTPCredentials).toHaveBeenLastCalledWith(null);
  });
});
