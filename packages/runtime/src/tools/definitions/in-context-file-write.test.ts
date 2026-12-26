/**
 * A project document kept In context is read-only for every file-writing tool,
 * even where it sits inside a write grant (the project library): one check in
 * the executor write plane, fed by the `in-context-file` grants.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { CheckpointManager } from "../../checkpoints/checkpoint-manager.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { webFetchPageFromContent } from "../web/web-fetch-result.js";
import {
  executeBuiltinTool,
  type BuiltinToolExecutorDeps
} from "./handlers/builtin-tool-executor.js";
import { buildWorkspaceGrants, inContextFileUnder } from "../sandbox-roots.js";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tmp(prefix: string): string {
  const root = makeTempDirSync(prefix);
  roots.push(root);
  return root;
}

async function run(d: BuiltinToolExecutorDeps, name: string, args: unknown): Promise<any> {
  const call = {
    id: "call-1",
    type: "function",
    function: { name, arguments: JSON.stringify(args) }
  } as ProviderToolCall;
  const out = (await executeBuiltinTool(d, call)).split("\n\n__MOKUN_UI_DIFF__")[0]!;
  try {
    return JSON.parse(out);
  } catch {
    return out;
  }
}

interface Fixture {
  workspace: string;
  library: string;
  contextFile: string;
  siblingFile: string;
  docx: string;
  deps(inContext: boolean): BuiltinToolExecutorDeps;
}

const REFUSAL =
  "is a project document kept In context, which is read-only for Mokun. If Mokun saved it, write the changed version as a new file and call save_project_document {path, replaces:";

async function fixture(): Promise<Fixture> {
  const workspace = tmp("mokun-ctx-ws-");
  const library = tmp("mokun-ctx-lib-");
  mkdirSync(path.join(library, "Handbuch"), { recursive: true });
  const contextFile = path.join(library, "Handbuch", "Leitfaden.md");
  const siblingFile = path.join(library, "Handbuch", "Notizen.md");
  writeFileSync(contextFile, "Original text\n");
  writeFileSync(siblingFile, "Sibling text\n");
  const manager = new CheckpointManager(workspace);
  manager.beginRun("edit");
  const base = (grants: BuiltinToolExecutorDeps["grants"]): BuiltinToolExecutorDeps => ({
    workspaceRoot: workspace,
    webSearch: {
      search: async () => "",
      fetchUrl: async () => webFetchPageFromContent("", "http://fixture.local")
    },
    chatDeliverableScope: { sessionId: "sess1" },
    checkpointManager: manager,
    grants
  });
  const made = await run(
    base(buildWorkspaceGrants({ workingFolder: library })),
    "create_document",
    { title: "Angebot", path: "Angebot.docx", blocks: [{ type: "paragraph", text: "Hallo Welt" }] }
  );
  expect(made.success).toBe(true);
  const docx = path.join(library, "Angebot.docx");
  return {
    workspace,
    library,
    contextFile,
    siblingFile,
    docx,
    deps: (inContext) =>
      base(
        buildWorkspaceGrants({
          projectLibrary: library,
          inContextFiles: inContext
            ? [
                { path: contextFile, name: "Leitfaden.md" },
                { path: docx, name: "Angebot.docx" }
              ]
            : []
        })
      )
  };
}

describe("project documents kept In context", () => {
  it("refuses edit_document on an In-context file and leaves its bytes alone", async () => {
    const f = await fixture();
    const before = readFileSync(f.docx);
    const result = await run(f.deps(true), "edit_document", {
      path: f.docx,
      ops: [{ op: "replace_text", find: "Hallo", replace: "Servus" }]
    });
    expect(result.success).toBe(false);
    expect(result.error).toContain(`Angebot.docx ${REFUSAL}`);
    expect(readFileSync(f.docx).equals(before)).toBe(true);
  });

  it.each([
    ["workspace_append", (p: string) => ({ path: p, content: "more" })],
    ["workspace_create", (p: string) => ({ path: p, content: "new" })],
    [
      "workspace_replace",
      (p: string) => ({ path: p, old_string: "Original", new_string: "Changed" })
    ],
    ["workspace_delete", (p: string) => ({ path: p })],
    ["workspace_move", (p: string) => ({ from: p, to: path.join(path.dirname(p), "moved.md") })]
  ])("refuses %s on an In-context file", async (tool, argsFor) => {
    const f = await fixture();
    const result = await run(f.deps(true), tool, argsFor(f.contextFile));
    expect(JSON.stringify(result)).toContain(`Leitfaden.md ${REFUSAL}`);
    expect(readFileSync(f.contextFile, "utf8")).toBe("Original text\n");
  });

  it("refuses moving a file over an In-context one and deleting the folder that holds it", async () => {
    const f = await fixture();
    const d = f.deps(true);
    const over = await run(d, "workspace_move", {
      from: f.siblingFile,
      to: f.contextFile,
      overwrite: true
    });
    expect(JSON.stringify(over)).toContain(REFUSAL);
    expect(readFileSync(f.contextFile, "utf8")).toBe("Original text\n");
    expect(readFileSync(f.siblingFile, "utf8")).toBe("Sibling text\n");
    const folder = await run(d, "workspace_delete", {
      path: path.dirname(f.contextFile),
      recursive: true
    });
    expect(JSON.stringify(folder)).toContain(REFUSAL);
    expect(readFileSync(f.contextFile, "utf8")).toBe("Original text\n");
  });

  it("still writes a sibling library file that is not In context, and reads the In-context one", async () => {
    const f = await fixture();
    const d = f.deps(true);
    const written = await run(d, "workspace_replace", {
      path: f.siblingFile,
      old_string: "Sibling",
      new_string: "Edited"
    });
    expect(written.success).not.toBe(false);
    expect(readFileSync(f.siblingFile, "utf8")).toBe("Edited text\n");
    const read = await run(d, "workspace_read", { path: f.contextFile });
    expect(JSON.stringify(read)).toContain("Original text");
  });

  it("makes the file writable again once it is no longer In context", async () => {
    const f = await fixture();
    const edit = {
      path: f.contextFile,
      old_string: "Original",
      new_string: "Changed"
    };
    const refused = await run(f.deps(true), "workspace_replace", edit);
    expect(JSON.stringify(refused)).toContain(REFUSAL);
    const allowed = await run(f.deps(false), "workspace_replace", edit);
    expect(allowed.success).not.toBe(false);
    expect(readFileSync(f.contextFile, "utf8")).toBe("Changed text\n");
  });
});

describe("inContextFileUnder", () => {
  it("names the document for the file, a folder holding it and a spelling that reaches it", () => {
    const library = tmp("mokun-ctx-lib-");
    mkdirSync(path.join(library, "E"), { recursive: true });
    const file = path.join(library, "E", "Plan.md");
    const grants = buildWorkspaceGrants({
      projectLibrary: library,
      inContextFiles: [{ path: file, name: "Plan.md" }]
    });
    expect(inContextFileUnder(file, { grants })?.label).toBe("Plan.md");
    expect(inContextFileUnder(path.dirname(file), { grants })?.label).toBe("Plan.md");
    expect(inContextFileUnder(path.join(library, "E", "..", "E", "Plan.md"), { grants })).not.toBe(
      null
    );
    expect(inContextFileUnder(path.join(library, "E", "Other.md"), { grants })).toBe(null);
  });
});
