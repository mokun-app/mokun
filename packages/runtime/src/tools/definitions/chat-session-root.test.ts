/**
 * The chat session folder is the workspace root of every tool: an artifact
 * created by one tool is found by the shell, the workspace tools and browser
 * verify under the SAME path, and no result names the `chats/` layout.
 *
 * Replays the failure path of a real session (2026-10-01): create_artifact
 * reported `artifacts/x/x.html`, `sed` on it failed, a workspace_replace miss
 * leaked `chats/<sessionId>/…`, and the model lost track of its own file.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import {
  chatDeliverableScope,
  chatProjectLibraryRoot,
  ensureChatSessionRoot
} from "../../workspace/chat-session-layout.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { webFetchPageFromContent } from "../web/web-fetch-result.js";
import {
  executeBuiltinTool,
  type BuiltinToolExecutorDeps
} from "./handlers/builtin-tool-executor.js";
import { buildWorkspaceGrants } from "../sandbox-roots.js";

const SESSION = "7477f2a4-68a1-44ab-9414-e53d048f9749";

function chatSession(): { project: string; root: string; deps: BuiltinToolExecutorDeps } {
  const project = makeTempDirSync("mokun Chat Workspace-");
  writeFileSync(
    path.join(project, ".mokun-chat-project.json"),
    JSON.stringify({ id: "default-chat" })
  );
  const root = ensureChatSessionRoot(project, SESSION);
  mkdirSync(chatProjectLibraryRoot(project), { recursive: true });
  return {
    project,
    root,
    deps: {
      workspaceRoot: root,
      sessionId: SESSION,
      chatDeliverableScope: chatDeliverableScope(SESSION),
      grants: buildWorkspaceGrants({ projectLibrary: chatProjectLibraryRoot(project) }),
      webSearch: {
        search: async () => "",
        fetchUrl: async () => webFetchPageFromContent("", "http://fixture.local")
      }
    }
  };
}

async function run(deps: BuiltinToolExecutorDeps, name: string, args: unknown): Promise<string> {
  const call = {
    id: `call-${name}`,
    type: "function",
    function: { name, arguments: JSON.stringify(args) }
  };
  try {
    return (await executeBuiltinTool(deps, call as ProviderToolCall)).split(
      "\n\n__MOKUN_UI_DIFF__"
    )[0]!;
  } catch (error) {
    // Tool failures reach the model as their message — that text must be clean too.
    return error instanceof Error ? error.message : String(error);
  }
}

const HTML =
  '<!DOCTYPE html><html><head><title>Q2</title></head><body><h1>Q2 Launch</h1><div class="stage">Plan</div></body></html>';

describe("chat session root — every tool sees the same path", () => {
  it("create_artifact, shell, workspace tools and browser verify agree on artifacts/…", async () => {
    const { root, deps } = chatSession();
    const created = JSON.parse(
      await run(deps, "create_artifact", { path: "artifacts/q2/q2.html", content: HTML })
    ) as {
      path: string;
    };
    expect(created.path).toBe("artifacts/q2/q2.html");
    expect(existsSync(path.join(root, "artifacts", "q2", "q2.html"))).toBe(true);

    const shell = await run(deps, "shell_exec", {
      command: "sed -n '1,1p' artifacts/q2/q2.html && ls artifacts/q2"
    });
    expect(shell).toContain("q2.html");
    expect(shell).not.toMatch(/No such file/);

    const listing = await run(deps, "workspace_ls", { path: "." });
    expect(listing).toContain("artifacts");
    expect(listing).not.toContain("chats");

    const miss = await run(deps, "workspace_replace", {
      path: "artifacts/q2/q2.html",
      old_string: "not in the file",
      new_string: "x"
    });
    expect(miss).toContain("artifacts/q2/q2.html");
    expect(miss).not.toContain("chats/");

    const replaced = await run(deps, "workspace_replace", {
      path: "artifacts/q2/q2.html",
      old_string: "Q2 Launch",
      new_string: "Q2 Product Launch"
    });
    expect(replaced).not.toContain("chats/");
    expect(readFileSync(path.join(root, "artifacts", "q2", "q2.html"), "utf8")).toContain(
      "Q2 Product Launch"
    );

    const smoke = await run(deps, "workspace_web_smoke", { html_path: "artifacts/q2/q2.html" });
    expect(smoke).not.toContain("chats/");
    expect(smoke).not.toContain("No index.html");
  }, 30_000);

  it("edits a promoted library artifact in place through the artifact tools", async () => {
    const { project, deps } = chatSession();
    const libraryFile = path.join(chatProjectLibraryRoot(project), "q2", "q2.html");
    mkdirSync(path.dirname(libraryFile), { recursive: true });
    writeFileSync(libraryFile, HTML);

    const patched = JSON.parse(
      await run(deps, "patch_artifact", {
        path: libraryFile,
        replacements: [{ old_string: "Q2 Launch", new_string: "Q2 Library Launch" }]
      })
    ) as { success: boolean };
    expect(patched.success).toBe(true);
    expect(readFileSync(libraryFile, "utf8")).toContain("Q2 Library Launch");
  });

  it("browser verify serves a promoted library page by its absolute path", async () => {
    const { project, deps } = chatSession();
    const libraryFile = path.join(chatProjectLibraryRoot(project), "q2", "q2.html");
    mkdirSync(path.dirname(libraryFile), { recursive: true });
    writeFileSync(libraryFile, HTML);

    const out = await run(deps, "workspace_browser_verify", { html_path: libraryFile });
    expect(out).not.toContain("requires `url` or `html_path`");
    const parsed = JSON.parse(out) as {
      html_path?: string;
      url?: string;
      page_title?: string;
      playwright_available?: boolean;
    };
    expect(parsed.html_path).toBe(libraryFile);
    if (parsed.playwright_available !== false) expect(parsed.page_title).toBe("Q2");
    expect(parsed.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/q2\.html$/);
  }, 60_000);

  it("refuses artifact paths outside the session and the library", async () => {
    const { deps } = chatSession();
    const out = await run(deps, "read_artifact", { path: "/etc/hosts" });
    expect(out).toMatch(/artifacts\/ or the project library/);
  });
});
