import { describe, expect, it } from "vitest";
import type { StoreMessage } from "../../contracts/store-message.js";
import {
  buildDeliverableFiles,
  deliverableKindOf,
  openTurnMessages
} from "./build-deliverable-files.js";
import type { MessagePresentation } from "../../contracts/presentation-types.js";
import { migrateTurnPresentations } from "./turn-presentation-migrate.js";

function msg(partial: Partial<StoreMessage> & Pick<StoreMessage, "role" | "text">): StoreMessage {
  return { id: `m${partial.order ?? 1}`, order: 1, createdAt: 1_700_000_000_000, ...partial };
}

function tool(order: number, writtenFiles: string[]): StoreMessage {
  return msg({
    role: "tool",
    text: "",
    order,
    toolName: "create_document",
    presentation: { writtenFiles } as MessagePresentation
  });
}

describe("buildDeliverableFiles", () => {
  it("lists user-facing kinds once, sorted by name, without working copies", () => {
    const files = buildDeliverableFiles([
      tool(2, [
        "skill_output/onepager.html",
        "skill_output/tmp/draft.html",
        "artifacts/report.pdf",
        "artifacts/notes.md",
        "artifacts/.hidden.png"
      ]),
      tool(3, ["/Users/alice/Desktop/Out.docx", "artifacts/report.pdf"])
    ]);
    expect(files).toEqual([
      { path: "skill_output/onepager.html", displayName: "onepager.html", kind: "html" },
      { path: "/Users/alice/Desktop/Out.docx", displayName: "Out.docx", kind: "document" },
      { path: "artifacts/report.pdf", displayName: "report.pdf", kind: "pdf" }
    ]);
  });

  it("reads rows stored before writtenFiles existed from their result text", () => {
    const files = buildDeliverableFiles([
      msg({
        role: "tool",
        toolName: "create_spreadsheet",
        text: JSON.stringify({
          success: true,
          writtenPaths: ["artifacts/budget.xlsx", "artifacts/budget.spec.json"]
        })
      }),
      msg({ role: "tool", toolName: "read_file", text: "plain output with artifacts/x.pdf" })
    ]);
    expect(files).toEqual([
      { path: "artifacts/budget.xlsx", displayName: "budget.xlsx", kind: "spreadsheet" }
    ]);
  });

  it("reads a stored writer that answers in prose from its call's path argument", () => {
    const files = buildDeliverableFiles([
      msg({
        role: "assistant",
        text: "",
        order: 2,
        toolCalls: [
          {
            id: "call_page",
            type: "function",
            function: {
              name: "workspace_create",
              arguments: JSON.stringify({ path: "artifacts/Trail Map.html", content: "<p>x</p>" })
            }
          },
          {
            id: "call_failed",
            type: "function",
            function: {
              name: "workspace_create",
              arguments: JSON.stringify({ path: "artifacts/Broken.html", content: "" })
            }
          }
        ]
      }),
      msg({
        role: "tool",
        order: 3,
        toolName: "workspace_create",
        toolCallId: "call_page",
        text: "[✓] Success → artifacts/Trail Map.html"
      }),
      msg({
        role: "tool",
        order: 4,
        toolName: "workspace_create",
        toolCallId: "call_failed",
        isError: true,
        text: "Error: disk full"
      })
    ]);
    expect(files).toEqual([
      { path: "artifacts/Trail Map.html", displayName: "Trail Map.html", kind: "html" }
    ]);
  });

  it("is undefined when nothing was written", () => {
    expect(buildDeliverableFiles([tool(2, ["src/app.ts", "data.json"])])).toBeUndefined();
  });

  it("classifies by extension, case-insensitively", () => {
    expect(deliverableKindOf("a/B.PPTX")).toBe("presentation");
    expect(deliverableKindOf("a\\b.csv")).toBe("spreadsheet");
    expect(deliverableKindOf("Makefile")).toBeUndefined();
  });

  it("takes the messages after the last user message", () => {
    const messages = [
      msg({ role: "user", text: "a", order: 1 }),
      tool(2, ["artifacts/old.pdf"]),
      msg({ role: "user", text: "b", order: 3 }),
      tool(4, ["artifacts/new.pdf"])
    ];
    expect(buildDeliverableFiles(openTurnMessages(messages))?.map((f) => f.path)).toEqual([
      "artifacts/new.pdf"
    ]);
  });
});

describe("migrateTurnPresentations deliverable files", () => {
  it("backfills a stored turn and leaves one that has them", () => {
    const stored = {
      turnId: "t",
      startedAt: 1,
      steps: [
        {
          id: "s1",
          kind: "tool" as const,
          phase: "completed" as const,
          title: "Made",
          summary: "",
          icon: "document" as const
        }
      ]
    };
    const messages = [
      msg({ role: "user", text: "make it", order: 1 }),
      tool(2, ["artifacts/plan.docx"]),
      msg({ id: "a1", role: "assistant", text: "Done", order: 3, turnPresentation: stored })
    ];
    const migrated = migrateTurnPresentations(messages).messages[2]!;
    expect(migrated.turnPresentation?.deliverableFiles).toEqual([
      { path: "artifacts/plan.docx", displayName: "plan.docx", kind: "document" }
    ]);
    const again = migrateTurnPresentations([...messages.slice(0, 2), migrated]).messages[2]!;
    expect(again).toBe(migrated);
  });
});
