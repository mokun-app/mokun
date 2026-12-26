import { describe, expect, it } from "vitest";
import { localOriginKey } from "../tools/browser-pane/browser-pane-dev-origins.js";

import {
  browserHostRememberRule,
  hostContextForCall,
  isOwnPageBrowserCall
} from "../agent/permission/permission-browser-ask.js";
import { describeBrowserCallForApproval } from "../agent/presentation/formatters/tool-labels-browser-approval.js";
import type { PermissionAskHostContext } from "../agent/permission/permission-ask-policy.js";
import { extractPermissionFacts } from "./permission-facts.js";
import { evaluatePermissionRules } from "./permission-rules.js";
import { parsePermissionRule } from "./permission-rule-parse.js";

const ROOT = "/ws";
const rule = (raw: string) => parsePermissionRule(raw, "allow", "user")!;
const decide = (raw: string[], args: Record<string, unknown>, page: string) =>
  evaluatePermissionRules(
    raw.map(rule),
    extractPermissionFacts("browser", args, [], { browserPageUrl: page }),
    ROOT
  );

const NAVIGATE = { action: "navigate", url: "https://garden.example/beds" };
const NAVIGATE_CHROME = { ...NAVIGATE, engine: "chrome" };
const TYPE = { action: "type", value: "tulips", target: { role: "textbox" } };
const TYPE_CHROME = { ...TYPE, engine: "chrome" };

describe("an allow rule covers only the engine it was granted for", () => {
  it("never lets a pane rule cover the user's Chrome", () => {
    expect(decide(["browser(domain:garden.example)"], NAVIGATE, "about:blank")).toBeDefined();
    expect(
      decide(["browser(domain:garden.example)"], NAVIGATE_CHROME, "about:blank")
    ).toBeUndefined();
    expect(
      decide(["browser(control:garden.example)"], TYPE_CHROME, "https://garden.example/")
    ).toBeUndefined();
    // A blanket allow and a folder rule are pane rules too.
    expect(decide(["browser"], NAVIGATE_CHROME, "about:blank")).toBeUndefined();
    expect(decide(["browser"], NAVIGATE, "about:blank")).toBeDefined();
  });

  it("never lets a Chrome rule cover the pane", () => {
    expect(
      decide(["browser(chrome-domain:garden.example)"], NAVIGATE_CHROME, "about:blank")
    ).toBeDefined();
    expect(
      decide(["browser(chrome-domain:garden.example)"], NAVIGATE, "about:blank")
    ).toBeUndefined();
    expect(
      decide(["browser(chrome-control:garden.example)"], TYPE, "https://garden.example/")
    ).toBeUndefined();
  });

  it("gives the user's Chrome no local dev host shortcut", () => {
    const page = "http://localhost:3000/";
    expect(decide(["browser(domain:localhost:3000)"], TYPE, page)).toBeDefined();
    expect(decide(["browser(chrome-domain:localhost:3000)"], TYPE_CHROME, page)).toBeUndefined();
    expect(decide(["browser(chrome-control:localhost:3000)"], TYPE_CHROME, page)).toBeDefined();
  });

  it("lets a deny rule of either engine stop a Chrome call", () => {
    const deny = parsePermissionRule("browser(domain:garden.example)", "deny", "user")!;
    const facts = extractPermissionFacts("browser", NAVIGATE_CHROME, [], {});
    expect(evaluatePermissionRules([deny], facts, ROOT)?.decision).toBe("deny");
  });
});

describe("a Chrome call is judged on the Chrome's page", () => {
  const context = {
    browserPage: { url: "http://localhost:3000/", tabs: [] },
    chromeBrowserPage: { url: "https://bank.example/account", tabs: [] }
  } as unknown as PermissionAskHostContext;
  const call = (args: Record<string, unknown>) => ({
    id: "c1",
    type: "function" as const,
    function: { name: "browser", arguments: JSON.stringify(args) }
  });

  it("swaps in the Chrome page, and the pane's page stands for pane calls only", () => {
    expect(hostContextForCall(context, call(TYPE_CHROME))?.browserPage?.url).toBe(
      "https://bank.example/account"
    );
    expect(hostContextForCall(context, call(TYPE))?.browserPage?.url).toBe(
      "http://localhost:3000/"
    );
  });

  it("has no page at all while the Chrome host has none, never the pane's", () => {
    const { chromeBrowserPage: _gone, ...paneOnly } = context;
    expect(hostContextForCall(paneOnly, call(TYPE_CHROME))?.browserPage).toBeUndefined();
  });

  it("takes the page url of the facts from the Chrome host", () => {
    const judged = hostContextForCall(context, call(TYPE_CHROME));
    const facts = extractPermissionFacts("browser", TYPE_CHROME, [], {
      ...(judged?.browserPage ? { browserPageUrl: judged.browserPage.url } : {})
    });
    expect(facts.url).toBe("https://bank.example/account");
    expect(facts.engine).toBe("chrome");
  });

  it("is never one of the conversation's own pages, even for a dev server origin", () => {
    const own = (args: Record<string, unknown>) =>
      isOwnPageBrowserCall(
        {
          toolName: "browser",
          browserPage: { url: "http://localhost:3000/", tabs: [] },
          devServerOrigins: [localOriginKey("http://localhost:3000/") ?? ""],
          workspaceRoot: ROOT
        } as never,
        args
      );
    expect(own(TYPE)).toBe(true);
    expect(own(TYPE_CHROME)).toBe(false);
  });
});

describe("the ask for the user's Chrome", () => {
  it("offers a Chrome rule, always the control one for page content", () => {
    const page = { url: "http://localhost:3000/", tabs: [] };
    expect(browserHostRememberRule(TYPE_CHROME, page)?.rule).toBe(
      "browser(chrome-control:localhost:3000)"
    );
    expect(browserHostRememberRule(TYPE, page)?.rule).toBe("browser(domain:localhost:3000)");
    expect(browserHostRememberRule(NAVIGATE_CHROME, undefined)?.rule).toBe(
      "browser(chrome-domain:garden.example)"
    );
  });

  it("says it is the user's own Chrome", () => {
    expect(describeBrowserCallForApproval(NAVIGATE_CHROME)).toMatch(/in your own browser/);
    expect(describeBrowserCallForApproval(NAVIGATE)).not.toMatch(/Chrome/);
  });
});
