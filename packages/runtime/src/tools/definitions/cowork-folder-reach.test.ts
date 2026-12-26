/**
 * Chat-Cowork-Folder-Parity Phase 1 — every F1 consumer reaches the chat
 * working folder through the grant plane, checkpointed and undoable; read-only
 * grants stay read-only; code mode (no grants) is unchanged.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { CheckpointManager } from "../../checkpoints/checkpoint-manager.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { resolveContainedWorkingDirectory } from "./handlers/shell/shell-working-directory.js";
import { webFetchPageFromContent } from "../web/web-fetch-result.js";
import {
  executeBuiltinTool,
  type BuiltinToolExecutorDeps
} from "./handlers/builtin-tool-executor.js";
import { buildWorkspaceGrants } from "../sandbox-roots.js";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tmp(prefix: string): string {
  const root = makeTempDirSync(prefix);
  roots.push(root);
  return root;
}

function deps(
  root: string,
  overrides: Partial<BuiltinToolExecutorDeps> = {}
): BuiltinToolExecutorDeps {
  return {
    workspaceRoot: root,
    webSearch: {
      search: async () => "",
      fetchUrl: async () => webFetchPageFromContent("", "http://fixture.local")
    },
    chatDeliverableScope: { sessionId: "sess1" },
    ...overrides
  };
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

const DOC_ARGS = { title: "Bericht", blocks: [{ type: "paragraph", text: "Hallo" }] };

describe("working folder as a first-class root", () => {
  it("Office creators default into the working folder, checkpointed and undoable", async () => {
    const root = tmp("mokun-cowork-ws-");
    const folder = tmp("mokun-cowork-folder-");
    const manager = new CheckpointManager(root);
    manager.beginRun("report");
    const d = deps(root, {
      checkpointManager: manager,
      grants: buildWorkspaceGrants({ workingFolder: folder })
    });

    const doc = await run(d, "create_document", DOC_ARGS);
    expect(doc.success).toBe(true);
    expect(doc.path).toBe(path.join(folder, "Bericht.docx").split(path.sep).join("/"));
    expect(existsSync(path.join(folder, "Bericht.docx"))).toBe(true);
    // No sidecar pollution in the user's folder.
    expect(existsSync(path.join(folder, "Bericht.docx.spec.json"))).toBe(false);

    const sheet = await run(d, "create_spreadsheet", {
      title: "Kosten",
      sheets: [{ name: "Kosten", columns: ["Posten", "2025"], rows: [["Lizenzen", 13800]] }]
    });
    expect(sheet.success).toBe(true);
    expect(existsSync(path.join(folder, "Kosten.xlsx"))).toBe(true);

    const rewound = manager.rewindLast();
    expect(rewound?.errors).toEqual([]);
    expect(existsSync(path.join(folder, "Bericht.docx"))).toBe(false);
    expect(existsSync(path.join(folder, "Kosten.xlsx"))).toBe(false);
  });

  it("never overwrites a user's file that Mokun did not create; re-create of its own file updates it", async () => {
    const root = tmp("mokun-cowork-ws-");
    const folder = tmp("mokun-cowork-folder-");
    writeFileSync(path.join(folder, "Bericht.docx"), "USER FILE");
    const d = deps(root, { grants: buildWorkspaceGrants({ workingFolder: folder }) });

    const first = await run(d, "create_document", DOC_ARGS);
    expect(first.success).toBe(true);
    expect(first.path.endsWith("Bericht (2).docx")).toBe(true);
    expect(first.path_redirected).toMatchObject({ via: "name-taken", to: first.path });
    expect(readFileSync(path.join(folder, "Bericht.docx"), "utf8")).toBe("USER FILE");

    const again = await run(d, "create_document", { ...DOC_ARGS, path: "Bericht (2).docx" });
    expect(again.success).toBe(true);
    expect(again.path).toBe(first.path);

    const appended = await run(d, "create_document", {
      path: "Bericht (2).docx",
      mode: "append",
      blocks: [{ type: "paragraph", text: "Mehr" }]
    });
    expect(appended.success).toBe(true);
    expect(appended.mutate.total).toBe(2);
  });

  it("an explicit artifacts/ path stays a Mokun artifact", async () => {
    const root = tmp("mokun-cowork-ws-");
    const folder = tmp("mokun-cowork-folder-");
    const d = deps(root, { grants: buildWorkspaceGrants({ workingFolder: folder }) });
    const doc = await run(d, "create_document", { ...DOC_ARGS, path: "artifacts/r.docx" });
    expect(doc.path).toBe("artifacts/r.docx");
    // The workspace root is the chat session folder: the artifact lands right under it.
    expect(existsSync(path.join(root, "artifacts/r.docx"))).toBe(true);
  });

  it("without a folder the artifacts rule is unchanged", async () => {
    const root = tmp("mokun-cowork-ws-");
    const doc = await run(deps(root), "create_document", DOC_ARGS);
    expect(doc.path).toBe("artifacts/documents/Bericht.docx");
  });

  it("run_analysis reads folder files and writes output only into write grants", async () => {
    const root = tmp("mokun-cowork-ws-");
    const folder = tmp("mokun-cowork-folder-");
    const reference = tmp("mokun-cowork-ref-");
    writeFileSync(path.join(folder, "kosten.csv"), "posten,betrag\nLizenzen,13800\n");
    writeFileSync(path.join(reference, "ref.csv"), "a,b\n1,2\n");
    const d = deps(root, {
      grants: buildWorkspaceGrants({ workingFolder: folder, readOnlyRoots: [reference] })
    });

    const inspected = await run(d, "run_analysis", { file: "kosten.csv" });
    expect(inspected.success).toBe(true);
    expect(inspected.analyzedFile).toBe(path.join(folder, "kosten.csv").split(path.sep).join("/"));

    const fromReference = await run(d, "run_analysis", { file: path.join(reference, "ref.csv") });
    expect(fromReference.success).toBe(true);

    const blocked = await run(d, "run_analysis", {
      file: "kosten.csv",
      output_file: path.join(reference, "out.csv")
    });
    expect(blocked.success).toBe(false);
    expect(blocked.error).toMatch(/read-only folders are not writable/);
  });

  it("edit_cells edits a workbook in the folder in place; read-only grants are refused", async () => {
    const root = tmp("mokun-cowork-ws-");
    const folder = tmp("mokun-cowork-folder-");
    const reference = tmp("mokun-cowork-ref-");
    const d = deps(root, {
      grants: buildWorkspaceGrants({ workingFolder: folder, readOnlyRoots: [reference] })
    });
    await run(d, "create_spreadsheet", {
      path: "kosten.xlsx",
      sheets: [{ name: "Kosten", columns: ["Posten", "2025"], rows: [["Lizenzen", 13800]] }]
    });
    const edited = await run(d, "create_spreadsheet", {
      mode: "edit_cells",
      path: "kosten.xlsx",
      cells: [{ ref: "B2", value: 14000 }]
    });
    expect(edited.success).toBe(true);

    mkdirSync(reference, { recursive: true });
    const refused = await run(d, "create_spreadsheet", {
      mode: "edit_cells",
      path: path.join(reference, "x.xlsx"),
      cells: [{ ref: "A1", value: 1 }]
    });
    expect(refused.success).toBe(false);
  });

  it("docx embeds images that live in the working folder", async () => {
    const root = tmp("mokun-cowork-ws-");
    const folder = tmp("mokun-cowork-folder-");
    // 1x1 PNG
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64"
    );
    writeFileSync(path.join(folder, "logo.png"), png);
    const d = deps(root, { grants: buildWorkspaceGrants({ workingFolder: folder }) });
    const withImage = await run(d, "create_document", {
      title: "Mit Bild",
      blocks: [{ type: "image", image: { src: "logo.png" } }]
    });
    const without = await run(d, "create_document", {
      title: "Ohne Bild",
      blocks: [{ type: "image", image: { src: "missing.png" } }]
    });
    expect(withImage.bytes).toBeGreaterThan(without.bytes);
  });
});

describe("workspace_read by ref (document plane)", () => {
  it("reads a sheet window in the working folder by ref or by path#anchor", async () => {
    const root = tmp("mokun-cowork-ws-");
    const folder = tmp("mokun-cowork-folder-");
    const d = deps(root, { grants: buildWorkspaceGrants({ workingFolder: folder }) });
    await run(d, "create_spreadsheet", {
      path: "Lizenzen.xlsx",
      sheets: [
        {
          name: "Kosten",
          columns: ["Posten", "2024", "2025"],
          rows: [
            ["Hardware", 8000, 7200],
            ["Lizenzkosten", 12500, 13800]
          ]
        }
      ]
    });
    const byRef = await run(d, "workspace_read", { ref: "Lizenzen.xlsx#Kosten!A3:C3" });
    expect(byRef).toContain("| 3 | Lizenzkosten | 12500 | 13800 |");
    expect(byRef).toContain("| 1 | Posten | 2024 | 2025 |");
    expect(byRef).not.toContain("Hardware");
    const byPath = await run(d, "workspace_read", { path: "Lizenzen.xlsx#Kosten!A2:C2" });
    expect(byPath).toContain("Hardware");
    const bare = await run(d, "workspace_read", { path: "Lizenzen.xlsx", ref: "Kosten!B3" });
    expect(bare).toContain("| 3 | 12500 |");
  });
});

describe("shell cwd follows write grants", () => {
  it("defaults to the working folder and accepts paths inside it", () => {
    expect(resolveContainedWorkingDirectory("/ws", undefined, ["/work"])).toEqual({
      ok: true,
      cwd: "/work"
    });
    expect(resolveContainedWorkingDirectory("/ws", "sub", ["/work"])).toEqual({
      ok: true,
      cwd: "/work/sub"
    });
    expect(resolveContainedWorkingDirectory("/ws", "/ws/src", ["/work"])).toEqual({
      ok: true,
      cwd: "/ws/src"
    });
    expect(resolveContainedWorkingDirectory("/ws", "/etc", ["/work"]).ok).toBe(false);
  });

  it("code mode (no grants) keeps the workspace root", () => {
    expect(resolveContainedWorkingDirectory("/ws", undefined)).toEqual({ ok: true, cwd: "/ws" });
    // A write grant that is not a working folder (project library) is never the default cwd.
    expect(
      resolveContainedWorkingDirectory("/ws", undefined, ["/p/library"], { base: null })
    ).toEqual({ ok: true, cwd: "/ws" });
    expect(
      resolveContainedWorkingDirectory("/ws", "/p/library/x", ["/p/library"], { base: null }).ok
    ).toBe(true);
  });
});

describe("edit_document on the user's own files (Phase 8)", () => {
  it("edits a working-folder file in place, checkpointed; read-only folders are refused", async () => {
    const root = tmp("mokun-cowork-ws-");
    const folder = tmp("mokun-cowork-folder-");
    const reference = tmp("mokun-cowork-ref-");
    const manager = new CheckpointManager(root);
    manager.beginRun("edit");
    const d = deps(root, {
      checkpointManager: manager,
      grants: buildWorkspaceGrants({ workingFolder: folder, readOnlyRoots: [reference] })
    });
    const created = await run(d, "create_document", {
      title: "Angebot",
      blocks: [{ type: "paragraph", text: "Kunde: {{Kunde}}" }]
    });
    expect(created.success).toBe(true);
    expect(created.path).toBe(path.join(folder, "Angebot.docx").split(path.sep).join("/"));
    const original = readFileSync(path.join(folder, "Angebot.docx"));
    manager.beginRun("fill");

    const edited = await run(d, "edit_document", {
      path: "Angebot.docx",
      ops: [{ op: "fill_placeholders", values: { Kunde: "Muster GmbH" } }]
    });
    expect(edited).toMatchObject({
      success: true,
      status: "ok",
      kind: "docx",
      changes: ["filled Kunde (1×)"]
    });
    expect(edited.writtenPaths).toEqual([
      path.join(folder, "Angebot.docx").split(path.sep).join("/")
    ]);
    expect(readFileSync(path.join(folder, "Angebot.docx")).equals(original)).toBe(false);
    expect(manager.rewindLast()?.errors).toEqual([]);
    expect(readFileSync(path.join(folder, "Angebot.docx")).equals(original)).toBe(true);

    writeFileSync(path.join(reference, "fremd.docx"), original);
    const refused = await run(d, "edit_document", {
      path: path.join(reference, "fremd.docx"),
      ops: [{ op: "replace_text", find: "Kunde", replace: "X" }]
    });
    expect(refused).toMatchObject({
      success: false,
      error: expect.stringContaining("not writable")
    });
  });
});
