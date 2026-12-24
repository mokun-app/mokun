import { writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import { CheckpointManager } from "../../../checkpoints/checkpoint-manager.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";
import { applySiblingWriteNote } from "./tool-call-post-effects-sibling-writes.js";

function write(manager: CheckpointManager, root: string, rel: string): void {
  manager.recordBeforeWrite(rel);
  writeFileSync(path.join(root, rel), `${rel} ${Math.random()}`);
  manager.recordAfterWrite(rel);
}

describe("applySiblingWriteNote", () => {
  it("names a file another chat wrote meanwhile, once per file and chat", async () => {
    const root = await makeTempDir("mokun-sibling-note-");
    writeFileSync(path.join(root, "main.js"), "x");
    const mine = new CheckpointManager(root, "sess-mine");
    const theirs = new CheckpointManager(root, "sess-theirs");
    mine.beginRun("fix the loader");
    write(mine, root, "main.js");
    theirs.beginRun("add the tracker");
    write(theirs, root, "main.js");

    const loopCtx = new LoopTurnContext({
      workplanScope: { workspaceRoot: root, sessionId: "sess-mine" }
    });
    const served: string[] = [];
    const ctx = {
      loopCtx,
      sink: {
        addSystemMessage: () => undefined,
        addStructuredControl: (key: string, state: { summary?: string }) =>
          served.push(`${key}:${state.summary ?? ""}`)
      }
    } as unknown as PostEffectContext;
    const summary = {
      successfulWrites: [{ path: "main.js", tool: "workspace_replace" }],
      fileCount: 1,
      changedPaths: ["main.js"]
    };

    applySiblingWriteNote(ctx, summary);
    expect(served).toHaveLength(1);
    expect(served[0]).toContain("main.js (session sess-theirs)");

    applySiblingWriteNote(ctx, summary);
    expect(served).toHaveLength(1);
  });

  it("says nothing when this chat is alone in the checkout", async () => {
    const root = await makeTempDir("mokun-sibling-note-");
    writeFileSync(path.join(root, "main.js"), "x");
    const mine = new CheckpointManager(root, "sess-mine");
    mine.beginRun("fix the loader");
    write(mine, root, "main.js");
    const served: string[] = [];
    const ctx = {
      loopCtx: new LoopTurnContext({
        workplanScope: { workspaceRoot: root, sessionId: "sess-mine" }
      }),
      sink: { addStructuredControl: () => served.push("control") }
    } as unknown as PostEffectContext;
    applySiblingWriteNote(ctx, {
      successfulWrites: [{ path: "main.js", tool: "workspace_replace" }],
      fileCount: 1,
      changedPaths: ["main.js"]
    });
    expect(served).toEqual([]);
  });
});
