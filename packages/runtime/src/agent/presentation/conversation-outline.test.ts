import { describe, expect, it } from "vitest";
import type { StoreMessage } from "../../contracts/store-message.js";
import {
  chapterFromArgs,
  deriveConversationOutline,
  outlineToolPresentationFields,
  sideTaskFromArgs
} from "./conversation-outline.js";

let order = 0;
function user(text: string): StoreMessage {
  order += 1;
  return { id: `u${order}`, order, role: "user", text, createdAt: order };
}
function chapterRow(title: string, phase: "completed" | "failed" = "completed"): StoreMessage {
  order += 1;
  return {
    id: `t${order}`,
    order,
    role: "tool",
    text: "",
    createdAt: order,
    toolName: "mark_chapter",
    presentation: { kind: "tool", phase, title, summary: title, icon: "read", chapter: { title } }
  };
}

describe("conversation outline", () => {
  it("is null below three entries", () => {
    expect(deriveConversationOutline([user("one"), user("two")])).toBeNull();
  });

  it("lists each user request (first line) when no chapter was marked", () => {
    const outline = deriveConversationOutline([
      user("Fix the login\nmore"),
      user("Add tests"),
      user("Ship it")
    ]);
    expect(outline?.entries.map((entry) => [entry.kind, entry.title])).toEqual([
      ["request", "Fix the login"],
      ["request", "Add tests"],
      ["request", "Ship it"]
    ]);
  });

  it("uses the opening request plus marked chapters, skipping failed marks and control rows", () => {
    const messages = [
      user("Build the app"),
      chapterRow("Exploration"),
      chapterRow("Broken", "failed"),
      { ...user("internal"), audience: "control" as const },
      chapterRow("Implementation")
    ];
    const outline = deriveConversationOutline(messages);
    expect(outline?.entries.map((entry) => entry.title)).toEqual([
      "Build the app",
      "Exploration",
      "Implementation"
    ]);
    expect(outline?.entries[1]).toMatchObject({
      kind: "chapter",
      anchorMessageId: messages[1]!.id
    });
  });

  it("returns the same object for the same messages array", () => {
    const messages = [user("a"), user("b"), user("c")];
    expect(deriveConversationOutline(messages)).toBe(deriveConversationOutline(messages));
  });
});

describe("outline tool presentation", () => {
  it("clips chapter titles and requires one", () => {
    expect(chapterFromArgs({ title: "  " })).toBeUndefined();
    expect(chapterFromArgs({ title: "x".repeat(200) })?.title.length).toBeLessThanOrEqual(80);
  });

  it("builds an offered side task only with a prompt", () => {
    expect(sideTaskFromArgs({ title: "Remove dead code" })).toBeUndefined();
    expect(
      sideTaskFromArgs({ title: "Remove dead code", summary: "s", prompt: "Delete foo.ts" })
    ).toEqual({
      title: "Remove dead code",
      summary: "s",
      prompt: "Delete foo.ts",
      status: "offered"
    });
  });

  it("adds fields only for the outline tools", () => {
    expect(outlineToolPresentationFields("workspace_read", { title: "x" })).toEqual({});
    expect(outlineToolPresentationFields("mark_chapter", { title: "Tests" })).toEqual({
      outline: true,
      chapter: { title: "Tests" }
    });
    expect(outlineToolPresentationFields("suggest_side_task", {})).toEqual({ outline: true });
  });
});
