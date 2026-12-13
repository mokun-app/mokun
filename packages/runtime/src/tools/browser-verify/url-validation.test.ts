import { describe, expect, it, vi } from "vitest";

const addresses = vi.hoisted(
  () =>
    ({
      "alias.example": ["169.254.169.254"],
      "fe80.example": ["fe80::1"],
      "mixed.example": ["93.184.216.34", "100.100.100.200"],
      "public.example": ["93.184.216.34"],
      "lan.example": ["192.168.1.20"],
      "app.localhost": ["127.0.0.1", "::1"],
      "rebind.localhost": ["93.184.216.34"]
    }) as Record<string, string[]>
);
vi.mock("node:dns/promises", () => ({
  lookup: async (host: string) => {
    const found = addresses[host];
    if (!found) throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
    return found.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
  }
}));

import {
  isPrivateNetworkHost,
  validateBrowserVerifyUrl,
  validateBrowserVerifyUrlResolved
} from "./url-validation.js";

describe("validateBrowserVerifyUrlResolved", () => {
  it.each([
    ["a name that resolves to the metadata address", "http://alias.example/"],
    ["a name that resolves to a link-local address", "https://fe80.example/"],
    ["a name with one metadata address among its answers", "https://mixed.example/"]
  ])("refuses %s", async (_name, url) => {
    const checked = await validateBrowserVerifyUrlResolved(url);
    expect(checked.ok).toBe(false);
    if (!checked.ok) expect(checked.reason).toMatch(/metadata or link-local/);
  });

  it.each([
    ["a public name", "https://public.example/page"],
    ["a name on the LAN, as before", "http://lan.example/"],
    ["a name nothing resolves", "https://unknown.example/"],
    ["localhost", "http://localhost:5173/"],
    ["a *.localhost dev name", "http://app.localhost:5173/"],
    ["a loopback literal", "http://127.0.0.1:4321/"]
  ])("keeps %s", async (_name, url) => {
    expect((await validateBrowserVerifyUrlResolved(url)).ok).toBe(true);
  });

  it("still applies the literal rules", async () => {
    expect((await validateBrowserVerifyUrlResolved("http://169.254.169.254/")).ok).toBe(false);
    expect((await validateBrowserVerifyUrlResolved("ftp://public.example/")).ok).toBe(false);
  });
});

describe("private network on the browser pane path", () => {
  it("is refused by default and passes with allowPrivateNetwork", () => {
    for (const url of [
      "http://192.168.1.20/",
      "http://10.1.2.3:8080/",
      "http://172.20.0.5/",
      "http://[fd12:3456::1]/"
    ]) {
      expect(validateBrowserVerifyUrl(url).ok, url).toBe(false);
      expect(validateBrowserVerifyUrl(url, { allowPrivateNetwork: true }).ok, url).toBe(true);
    }
  });

  it("keeps metadata, link-local and other reserved ranges refused", () => {
    for (const url of [
      "http://169.254.169.254/",
      "http://[fe80::1]/",
      "http://100.100.100.200/",
      "http://0.0.0.0/",
      "http://metadata.google.internal/",
      "http://[fd00:ec2::254]/"
    ]) {
      expect(validateBrowserVerifyUrl(url, { allowPrivateNetwork: true }).ok, url).toBe(false);
    }
  });

  it("refuses a name that resolves to metadata even when private hosts pass", async () => {
    const resolveHost = async () => ["169.254.169.254"];
    expect(
      (
        await validateBrowserVerifyUrlResolved("http://nas.lan/", {
          allowPrivateNetwork: true,
          resolveHost
        })
      ).ok
    ).toBe(false);
    expect(
      (
        await validateBrowserVerifyUrlResolved("http://nas.lan/", {
          allowPrivateNetwork: true,
          resolveHost: async () => ["192.168.1.9"]
        })
      ).ok
    ).toBe(true);
  });

  it("recognises LAN hosts, not loopback or public names", () => {
    expect(
      ["192.168.0.1", "nas", "printer.local", "fd00::1", "router.home.arpa"].map(
        isPrivateNetworkHost
      )
    ).toEqual([true, true, true, true, true]);
    expect(
      ["localhost", "127.0.0.1", "example.com", "169.254.1.1", "8.8.8.8"].map(isPrivateNetworkHost)
    ).toEqual([false, false, false, false, false]);
  });
});
