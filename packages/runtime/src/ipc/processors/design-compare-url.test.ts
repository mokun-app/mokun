import { describe, expect, it } from "vitest";

import { checkCompareUrl } from "./design-compare-url.js";

const resolveTo =
  (...addresses: string[]) =>
  async () =>
    addresses;

describe("checkCompareUrl", () => {
  it("lets a loopback host load unasked", async () => {
    for (const url of [
      "http://localhost:5173/pricing",
      "http://127.0.0.1:3000/",
      "http://[::1]:8080/a",
      "http://shop.localhost:4000/"
    ]) {
      expect(await checkCompareUrl(url, undefined, resolveTo("127.0.0.1"))).toMatchObject({
        ok: true
      });
    }
  });

  it("asks before any other host and names the host to confirm", async () => {
    expect(
      await checkCompareUrl(
        "https://staging.example.com/pricing",
        undefined,
        resolveTo("93.184.216.34")
      )
    ).toEqual({ ok: false, code: "compare_host_unconfirmed", host: "staging.example.com" });
    expect(await checkCompareUrl("http://192.168.1.20:3000/", undefined)).toEqual({
      ok: false,
      code: "compare_host_unconfirmed",
      host: "192.168.1.20"
    });
  });

  it("loads a confirmed host, and only exactly that host", async () => {
    const resolve = resolveTo("93.184.216.34");
    expect(
      await checkCompareUrl("https://staging.example.com/pricing", "Staging.Example.com", resolve)
    ).toMatchObject({ ok: true });
    expect(
      await checkCompareUrl("https://evil.example.org/", "staging.example.com", resolve)
    ).toMatchObject({ ok: false, code: "compare_host_unconfirmed", host: "evil.example.org" });
  });

  it("asks for a name that resolves to the user's network, and refuses one that resolves to metadata", async () => {
    expect(
      await checkCompareUrl("http://app.example.com/", undefined, resolveTo("10.0.0.5"))
    ).toMatchObject({ ok: false, code: "compare_host_unconfirmed" });
    expect(
      await checkCompareUrl(
        "http://app.example.com/",
        "app.example.com",
        resolveTo("169.254.169.254")
      )
    ).toEqual({ ok: false, code: "url_refused" });
  });

  it("refuses cloud metadata and link-local addresses even when confirmed", async () => {
    for (const url of [
      "http://169.254.169.254/latest/meta-data",
      "http://metadata.google.internal/",
      "http://[fe80::1]/"
    ]) {
      const host = new URL(url).hostname;
      expect(await checkCompareUrl(url, host)).toEqual({ ok: false, code: "url_refused" });
    }
  });

  it("refuses what is not a plain web address", async () => {
    for (const url of [
      "file:///etc/passwd",
      "javascript:alert(1)",
      "ftp://localhost/",
      "http://user:secret@localhost:3000/",
      "localhost:3000",
      "not a url",
      ""
    ]) {
      expect(await checkCompareUrl(url, "localhost")).toEqual({ ok: false, code: "url_invalid" });
    }
  });
});
