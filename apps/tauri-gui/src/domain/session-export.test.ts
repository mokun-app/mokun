import { describe, expect, it } from "vitest";
import {
  buildSessionHtml,
  buildSessionMarkdown,
  sanitizeFilename,
  suggestedSessionTitle
} from "./session-export.js";

const messages = [
  { id: "u1", order: 0, role: "user", text: "Hello\nsecond line", createdAt: 0 },
  {
    id: "t1",
    order: 1,
    role: "tool",
    text: "ran it",
    createdAt: 0,
    toolName: "shell_start",
    presentation: {
      kind: "tool",
      phase: "completed",
      title: "Ran",
      summary: "echo hi",
      icon: "terminal"
    }
  },
  { id: "a1", order: 2, role: "assistant", text: "Hi <there>", createdAt: 0 },
  { id: "c1", order: 3, role: "assistant", text: "hidden", createdAt: 0, audience: "control" }
];

describe("session-export", () => {
  it("suggests a title from the first user line", () => {
    expect(suggestedSessionTitle(messages)).toBe("Hello");
    expect(suggestedSessionTitle([])).toBe("Mokun Chat");
  });

  it("builds a Markdown transcript with roles, tool labels, and no control rows", () => {
    const markdown = buildSessionMarkdown(messages, { title: "Hello", now: 0 });
    expect(markdown).toContain("# Hello");
    expect(markdown).toContain("## You\n\nHello\nsecond line");
    expect(markdown).toContain("### echo hi");
    expect(markdown).toContain("## Mokun\n\nHi <there>");
    expect(markdown).not.toContain("hidden");
  });

  it("builds escaped print HTML", () => {
    const html = buildSessionHtml(messages, { title: "Hello", now: 0 });
    expect(html).toContain("<h1>Hello</h1>");
    expect(html).toContain("Hi &lt;there&gt;");
    expect(html).not.toContain("hidden");
  });

  it("sanitizes filenames", () => {
    expect(sanitizeFilename('a/b:c?*"<>')).toBe("a-b-c-----");
    expect(sanitizeFilename("   ")).toBe("mokun-chat");
  });
});
