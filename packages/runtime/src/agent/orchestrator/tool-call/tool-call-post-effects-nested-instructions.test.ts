import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import { applyNestedInstructionAdmits } from "./tool-call-post-effects-nested-instructions.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";
import { makeTempDir } from "@mokun/core/test-support";

function makeCall(name: string, args: Record<string, unknown>, id = "c1") {
  return {
    id,
    type: "function" as const,
    function: { name, arguments: JSON.stringify(args) }
  };
}

async function webWorkspace(): Promise<string> {
  const root = await makeTempDir("mokun-nested-admit-");
  await mkdir(path.join(root, "packages", "web", "src"), { recursive: true });
  await writeFile(
    path.join(root, "packages", "web", "AGENTS.md"),
    "Use the web design tokens.",
    "utf8"
  );
  await writeFile(path.join(root, "AGENTS.md"), "Root rules.", "utf8");
  return root;
}

describe("applyNestedInstructionAdmits", () => {
  it("admits nothing for a call the harness refused", async () => {
    const workspaceRoot = await webWorkspace();
    const loopCtx = new LoopTurnContext({ responseMode: "code" });
    const addSystemNoticeOnce = vi.fn(() => true);
    applyNestedInstructionAdmits({
      workspaceRoot,
      isCodeMode: true,
      loopCtx,
      regularCalls: [makeCall("workspace_read", { path: "packages/web/src/app.ts" })],
      results: [
        { id: "c1", name: "workspace_read", content: "[permission denied]", harnessRefusal: true }
      ],
      history: { addSystemNoticeOnce }
    } as unknown as PostEffectContext);
    expect(addSystemNoticeOnce).not.toHaveBeenCalled();
    expect(loopCtx.files.admittedNestedInstructionRelPaths.size).toBe(0);
  });

  it("admits nearest nested AGENTS.md on workspace_read as a history notice", async () => {
    const workspaceRoot = await webWorkspace();
    const loopCtx = new LoopTurnContext({ responseMode: "code" });
    const notices: string[] = [];
    const addSystemNoticeOnce = vi.fn((content: string) => {
      notices.push(content);
      return true;
    });

    applyNestedInstructionAdmits({
      workspaceRoot,
      isCodeMode: true,
      loopCtx,
      results: [],
      regularCalls: [makeCall("workspace_read", { path: "packages/web/src/app.ts" })],
      history: { addSystemNoticeOnce }
    } as unknown as PostEffectContext);

    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("Use the web design tokens.");
    expect(notices[0]).toContain("packages/web/AGENTS.md");
    expect(notices[0]).not.toMatch(/^\[TOOL CONTEXT\]/);
    expect(loopCtx.files.admittedNestedInstructionRelPaths.has("packages/web/AGENTS.md")).toBe(
      true
    );

    applyNestedInstructionAdmits({
      workspaceRoot,
      isCodeMode: true,
      loopCtx,
      results: [],
      regularCalls: [makeCall("workspace_read", { path: "packages/web/src/other.ts" })],
      history: { addSystemNoticeOnce }
    } as unknown as PostEffectContext);
    expect(addSystemNoticeOnce).toHaveBeenCalledTimes(1);
  });

  it("admits from workspace_read paths[] and skips chat mode and root files", async () => {
    const workspaceRoot = await webWorkspace();
    const notices: string[] = [];
    const addSystemNoticeOnce = vi.fn((content: string) => {
      notices.push(content);
      return true;
    });

    const chatCtx = new LoopTurnContext({ responseMode: "chat" });
    applyNestedInstructionAdmits({
      workspaceRoot,
      isCodeMode: false,
      loopCtx: chatCtx,
      results: [],
      regularCalls: [makeCall("workspace_read", { path: "packages/web/src/app.ts" })],
      history: { addSystemNoticeOnce }
    } as unknown as PostEffectContext);
    expect(notices).toHaveLength(0);

    const codeCtx = new LoopTurnContext({ responseMode: "code" });
    applyNestedInstructionAdmits({
      workspaceRoot,
      isCodeMode: true,
      loopCtx: codeCtx,
      results: [],
      regularCalls: [makeCall("workspace_read", { path: "README.md" })],
      history: { addSystemNoticeOnce }
    } as unknown as PostEffectContext);
    expect(notices).toHaveLength(0);

    applyNestedInstructionAdmits({
      workspaceRoot,
      isCodeMode: true,
      loopCtx: codeCtx,
      results: [],
      regularCalls: [
        makeCall("workspace_read", { paths: ["packages/web/src/a.ts", "packages/web/src/b.ts"] })
      ],
      history: { addSystemNoticeOnce }
    } as unknown as PostEffectContext);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("Use the web design tokens.");
  });
});
