import { describe, expect, it } from "vitest";

import { resolveProbeRegistration } from "./mcp-preflight-auth.js";

describe("resolveProbeRegistration (same priority as MokunOAuthProvider)", () => {
  const server = {
    issuer: "https://a",
    pkceS256: true,
    dynamicRegistration: true,
    clientMetadataDocument: true,
    refreshTokens: true,
    scopesSupported: []
  };
  it("pre-registered → CIMD → DCR → manual", () => {
    expect(
      resolveProbeRegistration(true, [server], { clientId: "x", clientMetadataUrl: "https://c/d" })
    ).toBe("pre_registered");
    expect(resolveProbeRegistration(true, [server], { clientMetadataUrl: "https://c/d" })).toBe(
      "client_metadata"
    );
    expect(resolveProbeRegistration(true, [server], undefined)).toBe("dynamic");
    expect(
      resolveProbeRegistration(true, [{ ...server, dynamicRegistration: false }], undefined)
    ).toBe("manual_required");
    expect(resolveProbeRegistration(false, [], undefined)).toBe("not_needed");
  });
});
