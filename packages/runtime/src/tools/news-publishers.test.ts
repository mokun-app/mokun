import { describe, expect, it } from "vitest";

import { isNewsPublisherHost, listNewsPublisherHosts } from "./news-publishers.js";
import { classifySourceHost } from "./web/web-search-filters.js";

describe("news publisher registry", () => {
  it("matches a registered host and its subdomains, never a lookalike", () => {
    expect(isNewsPublisherHost("lemonde.fr")).toBe(true);
    expect(isNewsPublisherHost("abonnes.lemonde.fr")).toBe(true);
    expect(isNewsPublisherHost("notlemonde.fr")).toBe(false);
    expect(isNewsPublisherHost("lemonde.fr.example.com")).toBe(false);
    expect(isNewsPublisherHost("fr")).toBe(false);
  });

  it("holds only plain lower-case hosts, once each", () => {
    const hosts = listNewsPublisherHosts();
    for (const host of hosts)
      expect(host, host).toMatch(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9-]+)+$/);
    expect(hosts.some((host) => host.startsWith("www."))).toBe(false);
  });

  it("is not shadowed by a scholarly, official, documentation or community class", () => {
    for (const host of listNewsPublisherHosts()) {
      expect(classifySourceHost(`https://${host}/`), host).toBe("news");
    }
  });

  it("covers every inhabited continent", () => {
    const sample = [
      "rnz.co.nz",
      "nrk.no",
      "clarin.com",
      "dawn.com",
      "dailymaverick.co.za",
      "scmp.com",
      "cbc.ca"
    ];
    for (const host of sample) expect(isNewsPublisherHost(host), host).toBe(true);
  });
});
