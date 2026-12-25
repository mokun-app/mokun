import { describe, expect, it } from "vitest";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { applyRendererOwnedWritePreGuard } from "./renderer-owned-write-policy.js";

describe("renderer-owned write policy", () => {
  describe("renderer-owned files", () => {
    const write = (name: string, args: Record<string, unknown>): ProviderToolCall => ({
      id: `${name}-${String(args.path)}`,
      type: "function",
      function: { name, arguments: JSON.stringify(args) }
    });
    const run = (calls: ProviderToolCall[], offered: string[]) => {
      const messages: Array<{ id: string; message: string; guardId: string }> = [];
      const result = applyRendererOwnedWritePreGuard({
        regularCalls: calls,
        offeredToolNames: offered,
        guard: (tc, refusal, meta) => {
          messages.push({ id: tc.id, message: refusal.body, guardId: meta.guardId });
          return true;
        }
      });
      return { result, messages };
    };

    it("refuses content writes onto a board spec or an Office file, naming the tool that edits it", () => {
      const spec = "artifacts/board/.mokun/specs/board.html.whiteboard.json";
      const { result, messages } = run(
        [
          write("workspace_replace", { path: spec, old_string: "a", new_string: "b" }),
          write("workspace_create", {
            path: "artifacts/documents/bericht.docx",
            content: "{}"
          }),
          write("workspace_create", {
            path: "artifacts/documents/.mokun/specs/bericht.docx.office.json",
            content: "{}"
          }),
          write("workspace_create", { path: "artifacts/notes.md", content: "ok" })
        ],
        ["create_whiteboard_artifact", "create_document", "workspace_replace", "workspace_create"]
      );
      expect(result.regularCalls.map((tc) => tc.id)).toEqual([
        "workspace_create-artifacts/notes.md"
      ]);
      expect(messages.map((item) => item.guardId)).toEqual([
        "renderer_owned_write",
        "renderer_owned_write",
        "renderer_owned_write"
      ]);
      expect(messages[0]!.message).toContain(
        "Change it with create_whiteboard_artifact — ops on the ids artifact action=read lists"
      );
      expect(messages[1]!.message).toContain('create_document — mode "patch"');
    });

    it("names no tool the run does not offer, and leaves delete/move alone", () => {
      const { result, messages } = run(
        [
          write("workspace_create", { path: "docs/report.docx", content: "x" }),
          write("workspace_delete", { path: "docs/old.docx" })
        ],
        ["workspace_create", "workspace_delete"]
      );
      expect(messages).toHaveLength(1);
      expect(messages[0]!.message).not.toContain("create_document");
      expect(messages[0]!.message).toContain("binary OOXML container");
      expect(result.regularCalls.map((tc) => tc.function.name)).toEqual(["workspace_delete"]);
    });
  });
});
