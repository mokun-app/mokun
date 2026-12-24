import { afterEach, describe, expect, it, vi } from "vitest";

const dns = vi.hoisted(() => ({ lookup: vi.fn() }));
vi.mock("node:dns/promises", () => ({ lookup: dns.lookup }));

import { blockedIpReason, safeFetch, validateFetchUrl } from "./web-search.js";
import { ADMIT_EVERY_HOP } from "../../utils/tool-call-context.js";

afterEach(() => {
  vi.unstubAllGlobals();
  dns.lookup.mockReset();
});

describe("blockedIpReason IPv4-mapped IPv6", () => {
  it("blocks hex and expanded mapped loopback/private addresses", () => {
    expect(blockedIpReason("::ffff:127.0.0.1")).toMatch(/loopback/i);
    expect(blockedIpReason("::ffff:7f00:1")).toMatch(/loopback/i);
    expect(blockedIpReason("::ffff:0a00:0001")).toMatch(/private/i);
    expect(blockedIpReason("0:0:0:0:0:ffff:127.0.0.1")).toMatch(/loopback/i);
    expect(blockedIpReason("0:0:0:0:0:ffff:7f00:1")).toMatch(/loopback/i);
  });

  it("rejects mapped loopback URLs during validation", () => {
    const result = validateFetchUrl("http://[::ffff:7f00:1]/");
    expect(result.ok).toBe(false);
  });
});

describe("blockedIpReason reserved ranges", () => {
  it.each([
    "100.64.0.1",
    "100.100.100.200",
    "100.127.255.254",
    "192.0.0.8",
    "198.18.0.1",
    "198.19.255.255",
    "224.0.0.251",
    "239.255.255.250",
    "240.0.0.1",
    "255.255.255.255",
    "0.0.0.0",
    "fe80::1",
    "fe9a::1",
    "feab::1",
    "febf::1",
    "ff02::1",
    "fd12:3456::1",
    "::",
    "::1",
    "64:ff9b::7f00:1",
    "64:ff9b::10.0.0.5",
    "64:ff9b:1::1",
    "2002:7f00:1::1",
    "2002:0a00:0005::",
    "2001:0:4136:e378:8000:63bf:3fff:fdd2",
    "::10.0.0.1",
    "::ffff:100.100.100.200"
  ])("blocks %s", (address) => {
    expect(blockedIpReason(address), address).not.toBeNull();
  });

  it.each([
    "8.8.8.8",
    "100.63.255.255",
    "100.128.0.1",
    "198.17.255.255",
    "198.20.0.1",
    "223.255.255.254",
    "2606:4700:4700::1111",
    "2001:4860:4860::8888",
    "fec0::1",
    "64:ff9b::808:808",
    "2002:0808:0808::1",
    "::ffff:8.8.8.8"
  ])("allows %s", (address) => {
    expect(blockedIpReason(address), address).toBeNull();
  });

  it("blocks reserved literals through URL validation", () => {
    expect(validateFetchUrl("http://100.100.100.200/latest/meta-data/").ok).toBe(false);
    expect(validateFetchUrl("http://[febf::1]/").ok).toBe(false);
    expect(validateFetchUrl("http://[2002:7f00:1::]/").ok).toBe(false);
  });
});

describe("safeFetch DNS answers", () => {
  it("refuses a name when any of its addresses is blocked", async () => {
    dns.lookup.mockResolvedValue([
      { address: "93.184.216.34", family: 4 },
      { address: "100.100.100.200", family: 4 }
    ]);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(safeFetch("https://multi.example/", {}, ADMIT_EVERY_HOP)).rejects.toThrow(
      /resolves to a blocked/
    );
    expect(dns.lookup).toHaveBeenCalledWith("multi.example", { all: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("safeFetch connection guard", () => {
  it("fails closed when the name does not resolve", async () => {
    dns.lookup.mockRejectedValue(
      Object.assign(new Error("queryA ENOTFOUND"), { code: "ENOTFOUND" })
    );
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(safeFetch("https://nowhere.example/", {}, ADMIT_EVERY_HOP)).rejects.toThrow(
      /could not be resolved/
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("dials through the public-only dispatcher", async () => {
    dns.lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
    const fetchMock = vi.fn(async () => new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);
    await safeFetch("https://fine.example/", {}, ADMIT_EVERY_HOP);
    const init = (fetchMock.mock.calls[0] as unknown as [string, { dispatcher?: unknown }])[1];
    expect(init.dispatcher).toBeDefined();
  });
});

describe("safeFetch credential headers across redirects", () => {
  const redirectTo = (location: string) =>
    new Response(null, { status: 302, headers: { location } });
  const secretHeaders = {
    Authorization: "Bearer fake-token-value",
    Cookie: "sid=fake-session",
    "X-Api-Key": "fake-key",
    "Proxy-Authorization": "Basic ZmFrZTpmYWtl",
    Accept: "text/html"
  };
  const sentHeaders = (fetchMock: ReturnType<typeof vi.fn>, call: number) =>
    new Headers((fetchMock.mock.calls[call]![1] as RequestInit).headers);

  it("drops credentials on a cross-origin hop and keeps other headers", async () => {
    dns.lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(redirectTo("https://other.example/final"))
      .mockImplementationOnce(async () => new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await safeFetch("https://first.example/start", { headers: secretHeaders }, ADMIT_EVERY_HOP);
    expect(sentHeaders(fetchMock, 0).get("authorization")).toBe("Bearer fake-token-value");
    const second = sentHeaders(fetchMock, 1);
    for (const name of ["authorization", "cookie", "x-api-key", "proxy-authorization"]) {
      expect(second.has(name), name).toBe(false);
    }
    expect(second.get("accept")).toBe("text/html");
  });

  it("drops credentials when https downgrades to http on the same host", async () => {
    dns.lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(redirectTo("http://first.example/plain"))
      .mockImplementationOnce(async () => new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await safeFetch("https://first.example/start", { headers: secretHeaders }, ADMIT_EVERY_HOP);
    expect(sentHeaders(fetchMock, 1).has("authorization")).toBe(false);
  });

  it("keeps credentials on a same-origin redirect", async () => {
    dns.lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(redirectTo("https://first.example/moved"))
      .mockImplementationOnce(async () => new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await safeFetch("https://first.example/start", { headers: secretHeaders }, ADMIT_EVERY_HOP);
    expect(sentHeaders(fetchMock, 1).get("authorization")).toBe("Bearer fake-token-value");
  });
});

describe("blockedIpReason wording per range", () => {
  it.each([
    ["127.0.0.1", /loopback/],
    ["::1", /loopback/],
    ["0.1.2.3", /0\.0\.0\.0\/8/],
    ["10.1.2.3", /private IP ranges/],
    ["172.31.255.255", /private IP ranges/],
    ["192.168.1.1", /private IP ranges/],
    ["169.254.169.254", /link-local\/metadata/],
    ["100.100.100.200", /carrier-grade NAT/],
    ["192.0.0.9", /IETF protocol/],
    ["198.19.0.1", /benchmarking/],
    ["239.1.1.1", /multicast and reserved/],
    ["fe80::1", /link-local addresses/],
    ["fd00:ec2::254", /unique-local/],
    ["ff02::1", /multicast addresses/],
    ["64:ff9b:1::1", /NAT64/],
    ["2001:0:1::1", /Teredo/],
    ["::ffff:169.254.169.254", /link-local\/metadata/],
    ["2002:a9fe:a9fe::1", /link-local\/metadata/],
    ["64:ff9b::a00:1", /private IP ranges/],
    ["fe80::1%en0", /link-local addresses/]
  ])("%s", (address, wording) => {
    expect(blockedIpReason(address)).toMatch(wording);
  });

  it("fails closed on text that looks like an address but is not one", () => {
    expect(blockedIpReason("1:2:3:4:5:6:7:8:9")).toMatch(/Unparseable IPv6/);
    expect(blockedIpReason("010.0.0.1")).toMatch(/Numeric IP encodings/);
    expect(blockedIpReason("example.com")).toBeNull();
  });
});

describe("validateFetchUrl numeric encodings", () => {
  it.each([
    "http://0x7f.1/",
    "http://0x7f000001/",
    "http://2130706433/",
    "http://017700000001/",
    "http://0177.0.0.1/",
    "http://127.1/",
    "http://[::ffff:127.0.0.1]/",
    "http://[::ffff:a9fe:a9fe]/",
    "http://localhost/",
    "http://foo.localhost/",
    "http://metadata.google.internal/"
  ])("rejects %s", (url) => {
    expect(validateFetchUrl(url).ok, url).toBe(false);
  });

  it("allows a public dotted address", () => {
    expect(validateFetchUrl("http://93.184.216.34/").ok).toBe(true);
  });
});
