import { describe, expect, it } from "vitest";

import {
  isLocalNetworkHost,
  isPublicSuffix,
  isRegistrableHost,
  registrableDomainOf
} from "./public-suffix.js";

describe("public suffix list", () => {
  it.each([
    "com",
    "uk",
    "co.uk",
    "com.au",
    "github.io",
    "vercel.app",
    "s3.amazonaws.com",
    "ngrok-free.app",
    "cloudfront.net",
    "",
    "a..b"
  ])("treats %s as a suffix", (host) => expect(isPublicSuffix(host)).toBe(true));

  it.each([
    "example.com",
    "news.example.co.uk",
    "me.github.io",
    "example.de",
    "a.io",
    "x.s3.amazonaws.com"
  ])("accepts %s", (host) => expect(isRegistrableHost(host)).toBe(true));

  it.each([
    "10.0.0.5",
    "192.168.1.20",
    "127.0.0.1",
    "169.254.169.254",
    "[::1]",
    "localhost",
    "app.localhost",
    "printer.local",
    "intranet"
  ])("never lets a rule name %s", (host) => {
    expect(isLocalNetworkHost(host)).toBe(true);
    expect(isRegistrableHost(host)).toBe(false);
  });

  it("ignores case and a trailing root dot", () => {
    expect(isPublicSuffix("CO.UK.")).toBe(true);
    expect(isRegistrableHost("Example.COM.")).toBe(true);
  });

  it("names the registrant's domain of a public host only", () => {
    expect(registrableDomainOf("events.example.org")).toBe("example.org");
    expect(registrableDomainOf("WWW.Example.co.uk.")).toBe("example.co.uk");
    expect(registrableDomainOf("alice.github.io")).toBe("alice.github.io");
    expect(registrableDomainOf("github.io")).toBeUndefined();
    expect(registrableDomainOf("printer.local")).toBeUndefined();
    expect(registrableDomainOf("10.0.0.5")).toBeUndefined();
  });
});
