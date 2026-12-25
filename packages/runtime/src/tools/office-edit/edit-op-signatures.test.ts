import { writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { buildArtifactCraftToolResult } from "../../design/artifact-craft-policy.js";
import { applyChatSurfaceToolOverlays } from "../../chat/chat-surface-tool-overlays.js";
import { EDIT_DOCUMENT_TOOLS } from "../definitions/edit-document-tools.js";
import { handleEditDocumentTool } from "../definitions/handlers/edit-document-tool-handler.js";
import {
  EDIT_DOCUMENT_CRAFT_DOCTRINE,
  EDIT_DOCUMENT_OP_NAMES,
  EDIT_OP_SIGNATURES,
  editOpSignatureHint
} from "./edit-op-signatures.js";

async function letterDocx(): Promise<{ dir: string; file: string }> {
  const { Document, Packer, Paragraph, TextRun } = await import("docx");
  const dir = await makeTempDir("mokun-edit-signatures-");
  const file = path.join(dir, "offer.docx");
  const doc = new Document({
    sections: [{ children: [new Paragraph({ children: [new TextRun("Hello Ada, welcome.")] })] }]
  });
  await writeFile(file, await Packer.toBuffer(doc));
  return { dir, file: "offer.docx" };
}

describe("edit_document op signatures", () => {
  it("serves the op enum and the craft doctrine from one table", () => {
    const wire = EDIT_DOCUMENT_TOOLS[0]!.function.parameters as {
      properties: { ops: { items: { properties: { op: { enum: string[] } } } } };
    };
    expect(wire.properties.ops.items.properties.op.enum).toEqual([...EDIT_DOCUMENT_OP_NAMES]);
    for (const signatures of Object.values(EDIT_OP_SIGNATURES))
      for (const [op, signature] of Object.entries(signatures)) {
        expect(signature.startsWith(`{op:"${op}"`), op).toBe(true);
        expect(EDIT_DOCUMENT_CRAFT_DOCTRINE).toContain(signature);
      }
  });

  it("names the requested op's signature, or the format's list for an unknown op", () => {
    expect(editOpSignatureHint("pptx", "delete_slide")).toContain("slides:[n]");
    expect(editOpSignatureHint("docx", "explode")).toContain("fill_placeholders");
    expect(editOpSignatureHint("docx", "explode")).not.toContain("delete_slide");
  });

  it("returns the signature with an op that could not apply", async () => {
    const { dir, file } = await letterDocx();
    const result = JSON.parse(
      (await handleEditDocumentTool(
        "edit_document",
        {
          path: file,
          ops: [{ op: "explode" }, { op: "replace_text", replace: "Grace" }]
        },
        { workspaceRoot: dir }
      ))!
    ) as { failed: Array<{ op: string; signature: string }> };
    expect(result.failed).toHaveLength(2);
    expect(result.failed[0]!.signature).toContain("Word (.docx) ops:");
    expect(result.failed[1]!.signature).toContain('{op:"replace_text", find, replace, track?}');
  });

  it("serves the doctrine as a craft family only where edit_document is offered", () => {
    const served = buildArtifactCraftToolResult("edit_ops");
    expect(served.family).toBe("edit_ops");
    expect(served.craft).toContain("PDF");
    expect(buildArtifactCraftToolResult("edit_document").family).toBe("edit_ops");
    const design = { unofferedTools: new Set(["edit_document"]) };
    expect(buildArtifactCraftToolResult("edit_ops", design).success).toBe(false);
    expect(buildArtifactCraftToolResult("list", design).families?.map((f) => f.id)).not.toContain(
      "edit_ops"
    );
  });

  it("points at the craft family only when get_artifact_craft is offered", () => {
    const edit = EDIT_DOCUMENT_TOOLS[0]!;
    const withCraft = applyChatSurfaceToolOverlays([
      edit,
      { type: "function", function: { name: "get_artifact_craft", description: "x" } }
    ]);
    expect(withCraft[0]!.function.description).toContain('get_artifact_craft("edit_ops")');
    expect(applyChatSurfaceToolOverlays([edit])[0]!.function.description).not.toContain(
      "get_artifact_craft"
    );
  });
});
