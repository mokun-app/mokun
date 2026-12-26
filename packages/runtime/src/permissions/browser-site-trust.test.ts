import { describe, expect, it } from "vitest";

import {
  evaluatePermissionRules,
  extractPermissionFacts,
  isAllowRuleTrusted,
  type PermissionRuleDecision,
  type PermissionRuleSource
} from "./permission-rules.js";
import { parsePermissionRule } from "./permission-rule-parse.js";
import {
  approvedPrivateNavigationHostsOf,
  isPrivateNavigationApproved,
  privateNavigationHostsOf,
  withPrivateNavigationApproval
} from "../tools/approval/private-navigation.js";

const ROOT = "/ws";
const SHOP = "https://shop.example.com/cart";
const rule = (
  raw: string,
  decision: PermissionRuleDecision = "allow",
  source: PermissionRuleSource = "user"
) => parsePermissionRule(raw, decision, source)!;
const decide = (rules: ReturnType<typeof rule>[], args: Record<string, unknown>, page = SHOP) =>
  evaluatePermissionRules(
    rules,
    extractPermissionFacts("browser", args, [], { browserPageUrl: page }),
    ROOT
  );

describe("browser(control:host)", () => {
  const control = rule("browser(control:shop.example.com)");
  const domain = rule("browser(domain:shop.example.com)");

  it("parses as a host rule that reaches page content, for the browser tool only", () => {
    expect(control.pattern).toEqual({ kind: "domain", host: "shop.example.com", control: true });
    expect(parsePermissionRule("Read(control:x)", "allow", "user")?.pattern).toEqual({
      kind: "path",
      glob: "control:x"
    });
  });

  it("covers typing, keys, scripts, workflows and set_value on its host, subdomains included", () => {
    for (const args of [
      { action: "type", value: "x" },
      { action: "press", key: "Enter" },
      { action: "evaluate", expression: "document.title" },
      { action: "run_workflow", workflow: "checkout" },
      { action: "set_value", target: { ref: "e1" }, value: "x" },
      { action: "click", text: "Next" }
    ]) {
      expect(decide([control], args), JSON.stringify(args)).toBe(control);
    }
    expect(decide([control], { action: "type", value: "x" }, "https://pay.shop.example.com/")).toBe(
      control
    );
  });

  it("stays on its host", () => {
    expect(decide([control], { action: "type", value: "x" }, "https://evil.org/")).toBeUndefined();
    expect(decide([control], { action: "navigate", url: "https://evil.org/" })).toBeUndefined();
  });

  it("is not granted by the plain domain rule on a remote host", () => {
    expect(decide([domain], { action: "evaluate", expression: "1" })).toBeUndefined();
    expect(decide([domain], { action: "click", text: "Next" })).toBe(domain);
  });

  it("loses to deny and ask rules on the same host", () => {
    const deny = rule("browser(domain:shop.example.com)", "deny");
    const ask = rule("browser(control:shop.example.com)", "ask");
    expect(decide([control, deny], { action: "type", value: "x" })).toBe(deny);
    expect(decide([control, ask], { action: "type", value: "x" })).toBe(ask);
  });

  it("cannot be granted by a repository's rule file", () => {
    expect(isAllowRuleTrusted("project")).toBe(false);
    expect(isAllowRuleTrusted("local")).toBe(false);
    expect(isAllowRuleTrusted("claude-import")).toBe(false);
    expect(isAllowRuleTrusted("user")).toBe(true);
  });
});

describe("a plain domain rule on a local dev host", () => {
  const local = rule("browser(domain:localhost:5173)");
  const app = rule("browser(domain:localhost:3000)");

  it("covers content actions on the service it names by port", () => {
    const page = "http://localhost:5173/";
    expect(decide([local], { action: "type", value: "x" }, page)).toBe(local);
    expect(decide([local], { action: "evaluate", expression: "1" }, page)).toBe(local);
    expect(
      decide([app], { action: "evaluate", expression: "1" }, "http://app.localhost:3000/")
    ).toBe(app);
    expect(decide([local], { action: "evaluate", expression: "1" }, "http://localhost:9/")).toBe(
      undefined
    );
  });

  it("covers no service when it names no port", () => {
    const bare = rule("browser(domain:localhost)");
    expect(
      decide([bare], { action: "type", value: "x" }, "http://localhost:5173/")
    ).toBeUndefined();
  });

  it("still lets a deny rule win and does not reach other hosts", () => {
    const deny = rule("browser(domain:localhost)", "deny");
    expect(decide([local, deny], { action: "type", value: "x" }, "http://localhost:1/")).toBe(deny);
    expect(decide([local], { action: "type", value: "x" }, SHOP)).toBeUndefined();
  });
});

describe("a batch is covered only when every page it lands on is", () => {
  const control = rule("browser(control:shop.example.com)");
  const typing = (url: string) => ({
    action: "batch",
    steps: [
      { action: "navigate", url },
      { action: "type", value: "x" }
    ]
  });

  it("is covered on the ruled host", () => {
    expect(decide([control], typing("https://shop.example.com/login"), "https://other.org/")).toBe(
      control
    );
  });

  it("stays asked when it navigates to another host", () => {
    expect(decide([control], typing("https://evil.org/login"))).toBeUndefined();
  });
});

describe("private-network navigation", () => {
  const LAN = "http://192.168.1.20:5000/";
  const scoped = rule("browser(domain:192.168.1.20)");

  it("is not answered by a blanket browser allow, only by a host-scoped rule", () => {
    const blanket = rule("browser");
    expect(decide([blanket], { action: "navigate", url: LAN })).toMatchObject({ decision: "ask" });
    expect(decide([blanket, scoped], { action: "navigate", url: LAN })).toBe(scoped);
    expect(decide([scoped, blanket], { action: "navigate", url: LAN })).toBe(scoped);
    expect(decide([blanket], { action: "navigate", url: "https://example.com/" })).toBe(blanket);
  });

  it("needs no rule for the host of the page already open", () => {
    expect(decide([rule("browser")], { action: "navigate", url: `${LAN}x` }, LAN)).toMatchObject({
      decision: "allow"
    });
  });

  it("names the hosts the plane must approve, and not the open page's own", () => {
    const args = JSON.stringify({ action: "navigate", url: "nas.local:5000" });
    expect(privateNavigationHostsOf("browser", args, SHOP)).toEqual(["nas.local"]);
    expect(privateNavigationHostsOf("browser", args, "http://nas.local:5000/")).toEqual([]);
    expect(
      privateNavigationHostsOf(
        "browser",
        JSON.stringify({ action: "navigate", url: "10.0.0.7" }),
        SHOP
      )
    ).toEqual(["10.0.0.7"]);
    for (const url of [
      "https://example.com/",
      "http://localhost:3000/",
      "http://169.254.169.254/",
      "http://100.100.100.200/"
    ]) {
      expect(
        privateNavigationHostsOf("browser", JSON.stringify({ action: "navigate", url }), SHOP),
        url
      ).toEqual([]);
    }
    expect(privateNavigationHostsOf("web_fetch", args, SHOP)).toEqual([]);
  });

  it("lets a call that passed the plane open its own page's host as well", () => {
    const sameHost = JSON.stringify({ action: "navigate", url: `${LAN}stacks/web` });
    expect(privateNavigationHostsOf("browser", sameHost, LAN)).toEqual([]);
    expect(approvedPrivateNavigationHostsOf("browser", sameHost, LAN)).toEqual(["192.168.1.20"]);
    const elsewhere = JSON.stringify({ action: "navigate", url: "http://169.254.169.254/" });
    expect(approvedPrivateNavigationHostsOf("browser", elsewhere, LAN)).toEqual([]);
    expect(approvedPrivateNavigationHostsOf("web_fetch", sameHost, LAN)).toEqual([]);
  });

  it("carries the approval to the running call only", async () => {
    expect(isPrivateNavigationApproved(LAN)).toBe(false);
    await withPrivateNavigationApproval(["192.168.1.20"], async () => {
      await Promise.resolve();
      expect(isPrivateNavigationApproved(LAN)).toBe(true);
      expect(isPrivateNavigationApproved("http://192.168.1.21/")).toBe(false);
    });
    await withPrivateNavigationApproval([], async () => {
      expect(isPrivateNavigationApproved(LAN)).toBe(false);
    });
    expect(isPrivateNavigationApproved(LAN)).toBe(false);
  });
});
