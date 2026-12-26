import { describe, expect, it } from "vitest";

import { parsePermissionRule } from "../../permissions/permission-rule-parse.js";
import { createSessionShellGrants } from "../../permissions/session-shell-grants.js";
import { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import { DEFAULT_TOOL_RISK_MAP } from "../turn/tool-call/tool-risk-map.js";
import { createPermissionMiddleware } from "./permission-middleware.js";

const SHOP = "https://www.shop.example.com/cart";

interface Chat {
  /** Sends one browser call; returns the card's text when the user was asked. */
  call(args: Record<string, unknown>, page?: string): Promise<string | undefined>;
}

function chat(answer: boolean, settingsRules: string[] = []): Chat {
  const engine = new PermissionPolicyEngine([]);
  engine.setSettingsRules(
    "/ws",
    settingsRules.map((raw) => parsePermissionRule(raw, "ask", "user")!)
  );
  let card: string | undefined;
  let page: string | undefined;
  const middleware = createPermissionMiddleware(
    engine,
    {
      ask: async (_call, _reason, _lifecycle, options) => {
        card = options?.prompt?.displayReason;
        return answer;
      }
    },
    DEFAULT_TOOL_RISK_MAP,
    undefined,
    undefined,
    undefined,
    "/ws",
    undefined,
    undefined,
    () => ({
      osSandboxActive: true,
      shellAutoApprove: false,
      allowedCommands: [],
      ...(page
        ? { browserPage: { url: page, tabs: [] }, chromeBrowserPage: { url: page, tabs: [] } }
        : {})
    })
  )(async () => "RAN")!;
  return {
    async call(args, openPage) {
      card = undefined;
      page = openPage;
      await middleware({
        id: "c",
        type: "function",
        function: { name: "browser", arguments: JSON.stringify(args) }
      });
      return card;
    }
  };
}

const open = { action: "navigate", url: SHOP, engine: "chrome" };
const type = { action: "type", value: "tulips", target: { role: "textbox" }, engine: "chrome" };

describe("one Allow opens the site for the rest of the chat", () => {
  it("asks once, saying so, then clicks, types and moves on the site without asking", async () => {
    const session = chat(true);
    expect(await session.call(open)).toContain("shop.example.com for the rest of this chat");
    for (const args of [
      type,
      { action: "click", target: { ref: "e4" }, engine: "chrome" },
      { action: "set_value", target: { ref: "e5" }, value: "2", engine: "chrome" },
      { action: "navigate", url: "https://shop.example.com/pay", engine: "chrome" },
      { action: "batch", steps: [{ action: "scroll" }, { action: "click" }], engine: "chrome" }
    ]) {
      expect(await session.call(args, SHOP), JSON.stringify(args)).toBeUndefined();
    }
  });

  it("still asks each time for scripts and uploads, offering no grant", async () => {
    const session = chat(true);
    await session.call(open);
    for (const args of [
      { action: "evaluate", expression: "document.cookie", engine: "chrome" },
      { action: "upload", files: ["list.csv"], engine: "chrome" },
      {
        action: "batch",
        steps: [{ action: "click" }, { action: "evaluate", expression: "1" }],
        engine: "chrome"
      }
    ]) {
      const card = await session.call(args, SHOP);
      expect(card, JSON.stringify(args)).toBeDefined();
      expect(card).not.toContain("for the rest of this chat");
    }
  });

  it("stays on the allowed site and in the allowed browser", async () => {
    const session = chat(true);
    await session.call(open);
    expect(await session.call(type, "https://bank.example.com/")).toBeDefined();
    const pane = { action: "click", target: { ref: "e1" } };
    expect(await session.call(pane, SHOP)).toBeDefined();
  });

  it("grants nothing on a no", async () => {
    const session = chat(false);
    await session.call(open);
    expect(await session.call(type, SHOP)).toBeDefined();
  });

  it("never answers a rule that says ask", async () => {
    const session = chat(true, ["browser(domain:shop.example.com)"]);
    await session.call(open);
    expect(await session.call(type, SHOP)).toBeDefined();
  });

  it("goes on in the chat's next scope", () => {
    const grants = createSessionShellGrants();
    grants.browserSites.add("browser(chrome-control:shop.example.com)");
    const restored = createSessionShellGrants({ restore: grants.snapshot() });
    expect([...restored.browserSites]).toEqual(["browser(chrome-control:shop.example.com)"]);
  });
});
