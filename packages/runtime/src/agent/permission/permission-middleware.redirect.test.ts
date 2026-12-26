/**
 * A fetch's redirect hops are judged by the rules that admitted the call: the
 * chain runs through the real permission middleware, safeFetch and a stubbed
 * network that redirects.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("node:dns/promises", () => ({
  lookup: vi.fn(async () => [{ address: "93.184.216.34", family: 4 }])
}));

import { parsePermissionRule } from "../../permissions/permission-rule-parse.js";
import { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import { hopRefusal } from "../../permissions/redirect-admission.js";
import { safeFetch } from "../../tools/web/web-search-ssrf.js";
import { currentHopAdmission } from "../../utils/tool-call-context.js";
import { createPermissionMiddleware } from "./permission-middleware.js";
import { DEFAULT_TOOL_RISK_MAP } from "../turn/tool-call/tool-risk-map.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Redirect table: request URL → Location; anything else answers 200. */
function stubNetwork(redirects: Record<string, string>): string[] {
  const requested: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      requested.push(url);
      const location = redirects[url];
      return location
        ? new Response(null, { status: 302, headers: { location } })
        : new Response("page", { status: 200 });
    })
  );
  return requested;
}

async function fetchThroughPlane(
  rules: Array<[string, "allow" | "deny" | "ask"]>,
  tool: "web_fetch" | "download_file",
  url: string
): Promise<string> {
  const engine = new PermissionPolicyEngine([]);
  engine.setSettingsRules(
    "/ws",
    rules.map(([raw, decision]) => parsePermissionRule(raw, decision, "user")!)
  );
  const run = createPermissionMiddleware(
    engine,
    { ask: async () => true },
    DEFAULT_TOOL_RISK_MAP,
    undefined,
    undefined,
    undefined,
    "/ws"
  )(async () => {
    try {
      const { finalUrl } = await safeFetch(url, {}, currentHopAdmission());
      return `fetched ${finalUrl}`;
    } catch (error) {
      return `error ${(error as Error).message}`;
    }
  });
  return await run!({
    id: "c1",
    type: "function",
    function: { name: tool, arguments: JSON.stringify({ url }) }
  });
}

describe("redirect hops under permission rules", () => {
  it.each(["web_fetch"] as const)(
    "%s: an allow rule on host A does not carry a redirect to host B",
    async (tool) => {
      const requested = stubNetwork({ "https://a.example/go": "https://b.example/x" });
      const result = await fetchThroughPlane(
        [["WebFetch(domain:a.example)", "allow"]],
        tool,
        "https://a.example/go"
      );
      expect(result).toMatch(/error Redirect to 'https:\/\/b\.example\/x' blocked: .*directly/);
      expect(requested).toEqual(["https://a.example/go"]);
    }
  );

  it.each(["web_fetch", "download_file"] as const)(
    "%s: a deny rule on B stops a redirect from an unruled host A",
    async (tool) => {
      stubNetwork({ "https://a.example/go": "https://b.example/x" });
      const result = await fetchThroughPlane(
        [["WebFetch(domain:b.example)", "deny"]],
        tool,
        "https://a.example/go"
      );
      expect(result).toMatch(/error Redirect to 'https:\/\/b\.example\/x' blocked: .*denied/);
    }
  );

  it("follows a path redirect inside the allowed host and its subdomains", async () => {
    const requested = stubNetwork({
      "https://a.example/old": "https://a.example/new",
      "https://a.example/new": "https://docs.a.example/final"
    });
    const result = await fetchThroughPlane(
      [["WebFetch(domain:a.example)", "allow"]],
      "web_fetch",
      "https://a.example/old"
    );
    expect(result).toBe("fetched https://docs.a.example/final");
    expect(requested).toHaveLength(3);
  });

  it("follows redirects freely when no rule narrows the call", async () => {
    stubNetwork({ "https://a.example/go": "https://b.example/x" });
    expect(await fetchThroughPlane([], "web_fetch", "https://a.example/go")).toBe(
      "fetched https://b.example/x"
    );
  });
});

describe("hopRefusal", () => {
  const allowed = { decision: "allow" as const, matchedRuleId: "user:WebFetch(domain:a.example)" };
  it("lets an answered ask continue on the host that was asked about only", () => {
    const ask = { decision: "ask" as const };
    const callUrls = ["https://a.example/x"];
    expect(
      hopRefusal({ original: ask, hop: ask, hopUrl: "https://a.example/y", callUrls })
    ).toBeUndefined();
    expect(
      hopRefusal({ original: ask, hop: ask, hopUrl: "https://b.example/y", callUrls })
    ).toMatch(/approved/);
  });
  it("refuses an unruled allow when the original needed a rule", () => {
    const hop = { decision: "allow" as const };
    expect(
      hopRefusal({ original: allowed, hop, hopUrl: "https://b.example/", callUrls: [] })
    ).toMatch(/allow rule/);
  });
});
