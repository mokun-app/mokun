import fs from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { resolvePermissionAskPreflight } from "./permission-ask-policy.js";
import { browserHostRememberRule } from "./permission-browser-ask.js";
import { resolveToolCallEffects } from "../../tools/tool-effects.js";
import {
  evaluatePermissionRules,
  extractPermissionFacts
} from "../../permissions/permission-rules.js";
import { parsePermissionRule } from "../../permissions/permission-rule-parse.js";
import { normalizeBrowserPaneUrl } from "../../tools/browser-pane/browser-pane-url.js";
import { resolveBrowserPermissionSubject } from "../../tools/browser-pane/browser-pane-permission.js";

function workspace(): { root: string; outside: string } {
  const base = makeTempDirSync("own-page-");
  const root = path.join(base, "chats", "sid-1");
  const outside = path.join(base, "other");
  fs.mkdirSync(path.join(root, "artifacts", "todo-app"), { recursive: true });
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(root, "artifacts", "todo-app", "index.html"), "<p>hi</p>");
  fs.writeFileSync(path.join(outside, "secret.html"), "<p>no</p>");
  fs.symlinkSync(outside, path.join(root, "escape"));
  return { root: fs.realpathSync(root), outside: fs.realpathSync(outside) };
}

const ask = (root: string, args: Record<string, unknown>, pageUrl?: string, forced = false) =>
  resolvePermissionAskPreflight({
    askReason: "ask",
    workspaceRoot: root,
    osSandboxActive: false,
    shellAutoApprove: false,
    allowedCommands: [],
    toolName: "browser",
    toolArgumentsJson: JSON.stringify(args),
    ...(forced ? { forced: true } : {}),
    ...(pageUrl ? { browserPage: { url: pageUrl, tabs: [] } } : {})
  });

describe("the conversation's own file page", () => {
  it("needs no dialog inside the workspace, however it is addressed", () => {
    const { root } = workspace();
    const page = `file://${root}/artifacts/todo-app/index.html`;
    expect(ask(root, { action: "navigate", url: page }).kind).toBe("allow");
    expect(ask(root, { action: "navigate", url: "artifacts/todo-app/index.html" }).kind).toBe(
      "allow"
    );
    expect(ask(root, { action: "evaluate", expression: "1+1" }, page).kind).toBe("allow");
    expect(ask(root, { action: "reload" }, page).kind).toBe("allow");
    expect(
      ask(root, {
        action: "batch",
        steps: [{ action: "navigate", url: "artifacts/todo-app/index.html" }, { action: "reload" }]
      }).kind
    ).toBe("allow");
    // A page that is not there yet resolves by its nearest existing parent.
    expect(
      ask(root, { action: "navigate", url: `file://${root}/artifacts/new/index.html` }).kind
    ).toBe("allow");
  });

  it("still asks for files outside the root, escapes, remote pages and forced asks", () => {
    const { root, outside } = workspace();
    const page = `file://${root}/artifacts/todo-app/index.html`;
    expect(ask(root, { action: "navigate", url: `file://${outside}/secret.html` }).kind).toBe(
      "ask"
    );
    expect(ask(root, { action: "navigate", url: `file://${root}/../other/secret.html` }).kind).toBe(
      "ask"
    );
    expect(ask(root, { action: "navigate", url: `file://${root}/escape/secret.html` }).kind).toBe(
      "ask"
    );
    expect(ask(root, { action: "navigate", url: "https://example.com" }, page).kind).toBe("ask");
    expect(ask(root, { action: "reload" }, `file://${outside}/secret.html`).kind).toBe("ask");
    expect(ask(root, { action: "reload" }, page, true).kind).toBe("ask");
  });
});

describe("viewport", () => {
  it("is a read, alone or in a batch with screenshots", () => {
    const kind = (args: Record<string, unknown>) =>
      resolveToolCallEffects("browser", args)?.externalEffects;
    expect(kind({ action: "viewport", width: 400, height: 800 })).toBeFalsy();
    expect(
      kind({ action: "batch", steps: [{ action: "viewport" }, { action: "screenshot" }] })
    ).toBeFalsy();
    expect(kind({ action: "click", text: "Go" })).toBe(true);
  });
});

describe("browser(file:<folder>) rule", () => {
  it("offers a folder rule for a file page and not for a mixed call", () => {
    const { root, outside } = workspace();
    const url = `file://${outside}/secret.html`;
    const rule = browserHostRememberRule({ action: "navigate", url }, undefined, root);
    expect(rule).toEqual({ rule: `browser(file:${outside})`, label: outside });
    const inside = browserHostRememberRule(
      { action: "reload" },
      {
        url: `file://${root}/artifacts/todo-app/index.html`,
        tabs: []
      },
      root
    );
    expect(inside).toEqual({
      rule: `browser(file:${path.join(root, "artifacts", "todo-app")})`,
      label: path.join("artifacts", "todo-app")
    });
    expect(
      browserHostRememberRule(
        {
          action: "batch",
          steps: [
            { action: "navigate", url },
            { action: "navigate", url: "https://example.com" }
          ]
        },
        undefined,
        root
      )
    ).toBeUndefined();
  });

  it("allows only files inside the folder, with symlinks resolved", () => {
    const { root, outside } = workspace();
    const allow = parsePermissionRule(`browser(file:${outside})`, "allow", "session")!;
    const decide = (args: Record<string, unknown>, page?: string) =>
      evaluatePermissionRules(
        [allow],
        extractPermissionFacts("browser", args, [], page ? { browserPageUrl: page } : {}),
        root
      );
    expect(decide({ action: "navigate", url: `file://${outside}/secret.html` })).toBe(allow);
    expect(decide({ action: "evaluate", expression: "1" }, `file://${outside}/secret.html`)).toBe(
      allow
    );
    expect(
      decide({ action: "navigate", url: `file://${root}/artifacts/todo-app/index.html` })
    ).toBeUndefined();
    expect(decide({ action: "navigate", url: `file://${outside}/../x.html` })).toBeUndefined();
    expect(decide({ action: "navigate", url: "https://example.com" })).toBeUndefined();
    const viaLink = parsePermissionRule(`browser(file:${root})`, "allow", "session")!;
    const facts = extractPermissionFacts("browser", {
      action: "navigate",
      url: `file://${root}/escape/secret.html`
    });
    expect(evaluatePermissionRules([viaLink], facts, root)).toBeUndefined();
    expect(parsePermissionRule("browser(file:relative/dir)", "allow", "session")).toBeUndefined();
  });
});

describe("a scheme-less workspace file address", () => {
  it("resolves to the file URL for permission subject and normalizer alike", () => {
    const { root } = workspace();
    const expected = `file://${root}/artifacts/todo-app/index.html`;
    expect(
      normalizeBrowserPaneUrl("artifacts/todo-app/index.html", "agent", { workspaceRoot: root })
    ).toEqual({ ok: true, url: expected });
    const subject = resolveBrowserPermissionSubject(
      { action: "navigate", url: "artifacts/todo-app/index.html" },
      undefined,
      root
    );
    expect(subject.urls).toEqual([expected]);
    // A path-shaped address that is no workspace file (missing, or escaping the root) is
    // neither a file nor a web address: one tool error, never an invented https host.
    expect(
      normalizeBrowserPaneUrl("artifacts/none.html", "agent", { workspaceRoot: root })
    ).toMatchObject({ ok: false });
    expect(
      normalizeBrowserPaneUrl("escape/secret.html", "agent", { workspaceRoot: root })
    ).toMatchObject({ ok: false });
  });
});
