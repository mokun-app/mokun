import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { parsePermissionRule } from "../../permissions/permission-rule-parse.js";
import { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { AnchorStateManager } from "../../workspace/anchor-state-manager.js";
import { DEFAULT_TOOL_RISK_MAP } from "../turn/tool-call/tool-risk-map.js";
import { executeToolCallsWithScheduler } from "../turn/tool-call/tool-executor.js";
import { runWithToolBatch } from "./permission-batch-ask.js";
import { createPermissionMiddleware } from "./permission-middleware.js";
import type { PermissionController } from "./permission-ask-types.js";
import type { PermissionAskContext } from "./permission-ask-transport.js";

function workspace(files: Record<string, string> = {}): string {
  const root = makeTempDirSync("ask-diff-");
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), text);
  }
  return root;
}

function call(id: string, name: string, args: Record<string, unknown>): ProviderToolCall {
  return { id, type: "function", function: { name, arguments: JSON.stringify(args) } };
}

/** What the dialog is handed for calls made in "ask before edits" mode. */
async function asksFor(
  root: string,
  calls: ProviderToolCall[],
  rules: string[] = []
): Promise<PermissionAskContext[]> {
  const asked: PermissionAskContext[] = [];
  const controller: PermissionController = {
    parksBatches: true,
    ask: async (_call, _reason, _lifecycle, context) => {
      asked.push(context!);
      return false;
    }
  };
  const engine = new PermissionPolicyEngine([]);
  engine.setSettingsRules(
    root,
    rules.map((rule) => parsePermissionRule(rule, "deny", "project")!)
  );
  const middleware = createPermissionMiddleware(
    engine,
    controller,
    DEFAULT_TOOL_RISK_MAP,
    undefined,
    undefined,
    undefined,
    root,
    undefined,
    undefined,
    () => ({
      osSandboxActive: false,
      shellAutoApprove: false,
      allowedCommands: [],
      approvalMode: "ask"
    }),
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    "chat-1"
  );
  const runner = middleware(async () => "ran")!;
  await runWithToolBatch(calls, () => executeToolCallsWithScheduler(calls, (tc) => runner(tc)));
  return asked;
}

async function diffFor(
  root: string,
  name: string,
  args: Record<string, unknown>,
  rules: string[] = []
): Promise<string | undefined> {
  const asked = await asksFor(root, [call("c1", name, args)], rules);
  expect(asked).toHaveLength(1);
  return asked[0]!.diff;
}

const SERVER = "const port = 3000;\nconst host = 'a';\nstart();\n";

describe("the diff a file ask carries", () => {
  it("shows an edit of an existing file and leaves the file alone", async () => {
    const root = workspace({ "server.js": SERVER });
    const diff = await diffFor(root, "workspace_replace", {
      path: "server.js",
      old_string: "const port = 3000;",
      new_string: "const port = 8080;"
    });
    expect(diff).toContain("--- server.js\n+++ server.js\n@@");
    expect(diff).toContain("-const port = 3000;\n+const port = 8080;");
    expect(readFileSync(path.join(root, "server.js"), "utf8")).toBe(SERVER);
  });

  it("shows a new file as added lines and a rewrite against the old text", async () => {
    const root = workspace({ "server.js": SERVER });
    const created = await diffFor(root, "workspace_create", {
      path: "notes/todo.txt",
      content: "water the plants\n"
    });
    expect(created).toContain("+water the plants");
    expect(created).not.toMatch(/^-(?!--)/m);
    const rewritten = await diffFor(root, "workspace_create", {
      path: "server.js",
      content: "stop();\n"
    });
    expect(rewritten).toContain("-start();");
    expect(rewritten).toContain("+stop();");
  });

  it("joins the files of a batch edit and of a patch", async () => {
    const root = workspace({ "a.txt": "one\n", "b.txt": "two\n" });
    const batch = await diffFor(root, "workspace_replace", {
      edits: [
        { path: "a.txt", old_string: "one", new_string: "uno" },
        { path: "b.txt", old_string: "two", new_string: "dos" }
      ]
    });
    expect(batch).toContain("+uno");
    expect(batch).toContain("+dos");
    const patch = await diffFor(root, "workspace_replace", {
      patch: "*** Begin Patch\n*** Update File: a.txt\n@@\n-one\n+eins\n*** End Patch"
    });
    expect(patch).toContain("-one\n+eins");
  });

  it("shows appended lines, anchored edits and a deleted file", async () => {
    const root = workspace({ "log.txt": "first", "list.txt": "apple\npear\n" });
    const appended = await diffFor(root, "workspace_append", {
      path: "log.txt",
      content: "second\n"
    });
    expect(appended).toContain("+second");

    const abs = path.join(root, "list.txt");
    const anchors = AnchorStateManager.reconcile(abs, ["apple", "pear", ""], "chat-1");
    const anchored = await diffFor(root, "workspace_edit_anchored", {
      files: [{ path: "list.txt", edits: [{ anchor: anchors[1], text: "plum" }] }]
    });
    expect(anchored).toContain("-pear\n+plum");

    const deleted = await diffFor(root, "workspace_delete", { path: "list.txt" });
    expect(deleted).toContain("-apple\n-pear");
  });

  it("gives one question for several calls the diff of all of them", async () => {
    const root = workspace({ "a.txt": "one\n", "b.txt": "two\n" });
    const asked = await asksFor(root, [
      call("c1", "workspace_replace", { path: "a.txt", old_string: "one", new_string: "uno" }),
      call("c2", "workspace_create", { path: "c.txt", content: "tres\n" })
    ]);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.diff).toContain("+uno");
    expect(asked[0]!.diff).toContain("+tres");
  });

  it("carries none when a call of the group cannot be shown", async () => {
    const root = workspace({ "a.txt": "one\n" });
    const asked = await asksFor(root, [
      call("c1", "workspace_replace", { path: "a.txt", old_string: "one", new_string: "uno" }),
      call("c2", "workspace_replace", { path: "a.txt", old_string: "uno", new_string: "ein" })
    ]);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.diff).toBeUndefined();
  });

  it.each([
    ["an edit that does not match", { path: "a.txt", old_string: "absent", new_string: "x" }],
    ["a missing file", { path: "gone.txt", old_string: "one", new_string: "x" }],
    ["a binary file", { path: "blob.bin", old_string: "one", new_string: "x" }]
  ])("asks without a diff for %s", async (_what, args) => {
    const root = workspace({ "a.txt": "one\n", "blob.bin": "one\u0000two" });
    expect(await diffFor(root, "workspace_replace", args)).toBeUndefined();
  });

  it("never reads a file outside the workspace, a credential file or a read-denied one", async () => {
    const outside = workspace({ "far.txt": "one\n" });
    const root = workspace({ ".env": "MODE=dev\n", "private/plan.txt": "one\n" });
    const edit = (file: string, old: string) => ({
      path: file,
      old_string: old,
      new_string: "changed"
    });
    const away = path.join(outside, "far.txt");
    expect(await diffFor(root, "workspace_replace", edit(away, "one"))).toBeUndefined();
    expect(await diffFor(root, "workspace_replace", edit(".env", "dev"))).toBeUndefined();
  });

  it("shows nothing of a file the user's rules keep from being read", async () => {
    const root = workspace({ "private/plan.txt": "one\n" });
    const asked = await asksFor(
      root,
      [
        call("c1", "workspace_replace", {
          path: "private/plan.txt",
          old_string: "one",
          new_string: "x"
        })
      ],
      ["Read(private/**)"]
    );
    // The rule may refuse the edit outright; a question it does raise carries no text.
    expect(asked.map((context) => context.diff)).toEqual(asked.map(() => undefined));
  });

  it.each([
    ["a credential file", ".env.local", "MODE=prod\n"],
    ["a key in the new text", "config.js", `const key = "sk-ant-api03-${"Q7".repeat(40)}";\n`]
  ])("shows no content for a write of %s", async (_what, file, content) => {
    const diff = await diffFor(workspace(), "workspace_create", { path: file, content });
    expect(diff).toBeUndefined();
  });
});
