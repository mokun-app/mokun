import { describe, expect, it } from "vitest";
import {
  missedNodeSecurityReleases,
  staleBaselineEntries,
  staleEnginePin,
  unacceptedAdvisories
} from "./advisory-freshness.mjs";

const audit = {
  vulnerabilities: {
    "zip-reader": {
      via: [{ title: "Zip bomb", range: "<=2.1.0", url: "https://example.test/a" }]
    },
    "tar-kit": {
      via: [{ title: "Path escape", range: "*", url: "https://example.test/b" }]
    },
    "doc-parser": { via: ["tar-kit"] }
  }
};

describe("staleBaselineEntries", () => {
  it("keeps entries whose newest release is still affected", () => {
    const errors = staleBaselineEntries(
      audit,
      { "tar-kit": "no fix", "doc-parser": "via tar-kit" },
      () => true
    );
    expect(errors).toEqual([]);
  });

  it("flags an entry once a release outside the range is published", () => {
    const errors = staleBaselineEntries(
      audit,
      { "zip-reader": "no fix" },
      (name, range) => !(name === "zip-reader" && range === "<=2.1.0")
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("zip-reader is stale");
    expect(errors[0]).toContain("<=2.1.0");
  });

  it("flags an entry that matches no advisory any more", () => {
    const errors = staleBaselineEntries(audit, { "old-lib": "fixed long ago" }, () => true);
    expect(errors).toEqual([
      "audit baseline entry old-lib matches no advisory any more — remove it"
    ]);
  });
});

describe("missedNodeSecurityReleases", () => {
  const releases = [
    { version: "v26.12.1", security: true },
    { version: "v26.12.0", security: false },
    { version: "v26.11.1", security: false },
    { version: "v26.10.2", security: true },
    { version: "v24.22.1", security: true }
  ];

  it("lists newer security releases of the pinned major only", () => {
    expect(missedNodeSecurityReleases("v26.11.1", releases)).toEqual(["v26.12.1"]);
  });

  it("is empty when the pin carries the latest security release", () => {
    expect(missedNodeSecurityReleases("v26.12.1", releases)).toEqual([]);
  });
});

describe("unacceptedAdvisories", () => {
  const report = {
    vulnerabilities: {
      "glob-kit": {
        severity: "high",
        via: [{ title: "ReDoS in extglobs", range: "*", url: "https://example.test/c" }]
      },
      "file-walker": { severity: "high", via: ["glob-kit"] },
      "mail-parser": {
        severity: "critical",
        via: [{ title: "Header injection", range: "<3.0.0", url: "https://example.test/d" }]
      },
      "date-fmt": {
        severity: "moderate",
        via: [{ title: "Slow parse", range: "<1.2.0", url: "https://example.test/e" }]
      }
    }
  };

  it("blocks every high or critical advisory when nothing is accepted", () => {
    expect(unacceptedAdvisories(report, {})).toEqual([
      "glob-kit: high (ReDoS in extglobs)",
      "file-walker: high (via glob-kit)",
      "mail-parser: critical (Header injection)"
    ]);
  });

  it("lets an accepted package and what is flagged only through it pass", () => {
    expect(unacceptedAdvisories(report, { "glob-kit": "no fix; unreachable" })).toEqual([
      "mail-parser: critical (Header injection)"
    ]);
  });

  it("refuses the error npm prints when the registry does not answer", () => {
    const outage = {
      message: "request to https://registry.example.test/bulk failed",
      error: { summary: "", detail: "" }
    };
    expect(() => unacceptedAdvisories(outage, {})).toThrow(/no report: request to https/);
    expect(() => unacceptedAdvisories({}, {})).toThrow(/no report/);
    expect(unacceptedAdvisories({ vulnerabilities: {} }, {})).toEqual([]);
  });
});

describe("staleEnginePin", () => {
  const pin = { tag: "b200", publishedAt: "2030-03-10T00:00:00Z" };
  const soon = Date.parse("2030-03-20T00:00:00Z");
  const advisory = (published_at, patched_versions) => ({
    ghsa_id: "GHSA-test",
    summary: "Overflow in the model reader",
    published_at,
    vulnerabilities: [{ patched_versions }]
  });

  it("passes a recent build that has every fix", () => {
    const fixed = [
      advisory("2030-03-15T00:00:00Z", ">= b199"),
      advisory("2030-01-01T00:00:00Z", "")
    ];
    expect(staleEnginePin(pin, fixed, soon)).toEqual([]);
  });

  it("names a fix that came in a later build", () => {
    expect(staleEnginePin(pin, [advisory("2030-03-01T00:00:00Z", "b201")], soon)).toEqual([
      "misses the fix for GHSA-test (Overflow in the model reader)"
    ]);
  });

  it("flags a newer advisory that names no fixed build", () => {
    expect(staleEnginePin(pin, [advisory("2030-03-12T00:00:00Z", null)], soon)).toHaveLength(1);
  });

  it("asks for the monthly update", () => {
    const later = Date.parse("2030-04-20T00:00:00Z");
    expect(staleEnginePin(pin, [], later)).toEqual(["is 41 days old"]);
  });
});
