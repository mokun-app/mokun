import { mkdirSync, rmSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { handleWorkspaceRemoveTool } from "./workspace-remove-tool-handlers.js";
import { extractWritePathsFromArgs, TOOL_EFFECTS } from "../../tool-effects.js";
import { ToolWriteSession } from "../tool-write-plane.js";
import { makeTempDirSync } from "@mokun/core/test-support";

let root = "";

beforeEach(() => {
  root = makeTempDirSync("mokun-remove-");
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** The real write plane without a checkpoint manager: the same remove/move, nothing recorded. */
function plainDeps() {
  const begun = ToolWriteSession.begin({ workspaceRoot: root }, "workspace_delete", {});
  if (!("session" in begun)) throw new Error("no write session");
  return { workspaceRoot: root, writes: begun.session.handlerContext() };
}

function parse(raw: string | null): Record<string, unknown> {
  expect(raw).not.toBeNull();
  return JSON.parse(raw as string) as Record<string, unknown>;
}

describe("workspace_delete", () => {
  it("returns null for unrelated tools", async () => {
    expect(await handleWorkspaceRemoveTool("workspace_read", {}, plainDeps())).toBeNull();
  });

  it("deletes a single file", async () => {
    writeFileSync(path.join(root, "a.ts"), "x");
    const result = parse(
      await handleWorkspaceRemoveTool("workspace_delete", { path: "a.ts" }, plainDeps())
    );
    expect(result.success).toBe(true);
    expect(result.deleted).toEqual(["a.ts"]);
    expect(existsSync(path.join(root, "a.ts"))).toBe(false);
  });

  it("deletes several files in one call and reports missing ones", async () => {
    writeFileSync(path.join(root, "a.ts"), "x");
    const result = parse(
      await handleWorkspaceRemoveTool(
        "workspace_delete",
        { paths: ["a.ts", "gone.ts"] },
        plainDeps()
      )
    );
    expect(result.deleted).toEqual(["a.ts"]);
    expect(result.not_found).toEqual(["gone.ts"]);
  });

  it("accepts a JSON-stringified paths array (local-model tolerance)", async () => {
    writeFileSync(path.join(root, "a.ts"), "x");
    writeFileSync(path.join(root, "b.ts"), "y");
    const result = parse(
      await handleWorkspaceRemoveTool("workspace_delete", { paths: '["a.ts","b.ts"]' }, plainDeps())
    );
    expect(result.deleted).toEqual(["a.ts", "b.ts"]);
  });

  it("refuses a non-empty directory unless recursive", async () => {
    mkdirSync(path.join(root, "dir"));
    writeFileSync(path.join(root, "dir", "a.ts"), "x");

    const guarded = parse(
      await handleWorkspaceRemoveTool("workspace_delete", { path: "dir" }, plainDeps())
    );
    expect(guarded.success).toBe(false);
    expect(existsSync(path.join(root, "dir", "a.ts"))).toBe(true);

    const forced = parse(
      await handleWorkspaceRemoveTool(
        "workspace_delete",
        { path: "dir", recursive: true },
        plainDeps()
      )
    );
    expect(forced.success).toBe(true);
    expect(existsSync(path.join(root, "dir"))).toBe(false);
  });

  it("refuses paths that escape the workspace", async () => {
    const result = parse(
      await handleWorkspaceRemoveTool("workspace_delete", { path: "../escape.ts" }, plainDeps())
    );
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.errors)).toContain("sandbox");
  });

  it("requires a path", async () => {
    const result = parse(await handleWorkspaceRemoveTool("workspace_delete", {}, plainDeps()));
    expect(result.success).toBe(false);
  });
});

describe("workspace_move", () => {
  it("moves a file and creates parent directories", async () => {
    writeFileSync(path.join(root, "a.ts"), "content");
    const result = parse(
      await handleWorkspaceRemoveTool(
        "workspace_move",
        { from: "a.ts", to: "nested/deep/b.ts" },
        plainDeps()
      )
    );
    expect(result.success).toBe(true);
    expect(existsSync(path.join(root, "a.ts"))).toBe(false);
    expect(readFileSync(path.join(root, "nested/deep/b.ts"), "utf8")).toBe("content");
  });

  it("refuses to clobber an existing destination without overwrite", async () => {
    writeFileSync(path.join(root, "a.ts"), "new");
    writeFileSync(path.join(root, "b.ts"), "old");

    const guarded = parse(
      await handleWorkspaceRemoveTool("workspace_move", { from: "a.ts", to: "b.ts" }, plainDeps())
    );
    expect(guarded.success).toBe(false);
    expect(readFileSync(path.join(root, "b.ts"), "utf8")).toBe("old");

    const forced = parse(
      await handleWorkspaceRemoveTool(
        "workspace_move",
        { from: "a.ts", to: "b.ts", overwrite: true },
        plainDeps()
      )
    );
    expect(forced.success).toBe(true);
    expect(readFileSync(path.join(root, "b.ts"), "utf8")).toBe("new");
  });

  it("reports a missing source instead of throwing", async () => {
    const result = parse(
      await handleWorkspaceRemoveTool(
        "workspace_move",
        { from: "gone.ts", to: "b.ts" },
        plainDeps()
      )
    );
    expect(result.success).toBe(false);
    expect(String(result.error)).toContain("source not found");
  });

  it("refuses a destination outside the workspace", async () => {
    writeFileSync(path.join(root, "a.ts"), "x");
    const result = parse(
      await handleWorkspaceRemoveTool(
        "workspace_move",
        { from: "a.ts", to: "../escape.ts" },
        plainDeps()
      )
    );
    expect(result.success).toBe(false);
    expect(String(result.error)).toContain("sandbox");
    expect(existsSync(path.join(root, "a.ts"))).toBe(true);
  });
});

describe("workspace_move in a chat (deliverable scope)", () => {
  const chat = { deliverableScope: { sessionId: "chat-1" } };

  // Live eval 2026-10-06: a thesis moved from artifacts/ to the chat root left the chat's files.
  it("refuses moving a deliverable out of artifacts/ and says it is already in place", async () => {
    mkdirSync(path.join(root, "artifacts"), { recursive: true });
    writeFileSync(path.join(root, "artifacts", "paper.docx"), "x");
    const result = parse(
      await handleWorkspaceRemoveTool(
        "workspace_move",
        { from: "artifacts/paper.docx", to: "paper.docx" },
        { ...plainDeps(), ...chat }
      )
    );
    expect(result.success).toBe(false);
    expect(String(result.error)).toContain("artifacts/paper.docx is already the right place");
    expect(existsSync(path.join(root, "artifacts", "paper.docx"))).toBe(true);
  });

  it("names the artifacts/ destination for a rename outside artifacts/", async () => {
    mkdirSync(path.join(root, "artifacts"), { recursive: true });
    writeFileSync(path.join(root, "artifacts", "paper.docx"), "x");
    const result = parse(
      await handleWorkspaceRemoveTool(
        "workspace_move",
        { from: "artifacts/paper.docx", to: "thesis.docx" },
        { ...plainDeps(), ...chat }
      )
    );
    expect(result.success).toBe(false);
    expect(String(result.error)).toContain("Move it to artifacts/thesis.docx");
  });

  it("moves within artifacts/ in a chat, and anywhere outside a chat", async () => {
    mkdirSync(path.join(root, "artifacts"), { recursive: true });
    writeFileSync(path.join(root, "artifacts", "paper.docx"), "x");
    const inChat = parse(
      await handleWorkspaceRemoveTool(
        "workspace_move",
        { from: "artifacts/paper.docx", to: "artifacts/documents/thesis.docx" },
        { ...plainDeps(), ...chat }
      )
    );
    expect(inChat.success).toBe(true);
    const outside = parse(
      await handleWorkspaceRemoveTool(
        "workspace_move",
        { from: "artifacts/documents/thesis.docx", to: "thesis.docx" },
        plainDeps()
      )
    );
    expect(outside.success).toBe(true);
  });
});

describe("checkpoint plane registration", () => {
  it("checkpoints both tools so a restore can undo them", () => {
    expect(TOOL_EFFECTS.workspace_delete?.checkpointedBy).toBe("executor");
    expect(TOOL_EFFECTS.workspace_move?.checkpointedBy).toBe("executor");
  });

  it("collects every path the tools touch as a checkpoint subject", () => {
    expect(extractWritePathsFromArgs("workspace_delete", { paths: ["a.ts", "b.ts"] })).toEqual([
      "a.ts",
      "b.ts"
    ]);
    // A move needs BOTH ends: the source to restore, the destination to remove.
    expect(extractWritePathsFromArgs("workspace_move", { from: "a.ts", to: "b.ts" })).toEqual([
      "a.ts",
      "b.ts"
    ]);
  });
});
