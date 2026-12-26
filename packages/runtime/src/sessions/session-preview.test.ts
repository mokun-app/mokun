import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdir } from "node:fs/promises";
import { makeTempDir } from "@mokun/core/test-support";
import { latinEquivalentLength } from "../utils/text-segmentation.js";
import { previewOfAnswer, previewOfMessages } from "./session-preview.js";
import { defaultSettings } from "../agent/theme.js";
import {
  getSessionsDir,
  listSessions,
  renameSession,
  saveSession,
  type SessionMeta
} from "./session-store.js";

describe("previewOfAnswer", () => {
  it("starts at the beginning, with markup flattened", () => {
    expect(
      previewOfAnswer("## Result\n\n**Done.** The   rent\nmatches the [invoice](https://x.test/i).")
    ).toBe("Result Done. The rent matches the invoice.");
  });

  it("leaves code fences and tables out", () => {
    const text =
      "Here is the fix.\n\n```ts\nconst secret = 1;\n```\n\n| a | b |\n|---|---|\n\nRun it again.";
    expect(previewOfAnswer(text)).toBe("Here is the fix. Run it again.");
  });

  it("cuts a long answer inside the budget at a grapheme, without a marker", () => {
    const out = previewOfAnswer(`${"word ".repeat(200)}end`);
    expect(latinEquivalentLength(out)).toBeLessThanOrEqual(200);
    expect(out.endsWith("…")).toBe(false);
    const emoji = previewOfAnswer("😀".repeat(400));
    expect([...emoji].every((c) => c === "😀")).toBe(true);
    expect(latinEquivalentLength(emoji)).toBeLessThanOrEqual(200);
  });

  it("budgets CJK text by cost, not by code units", () => {
    const out = previewOfAnswer("你好".repeat(200));
    expect(latinEquivalentLength(out)).toBeLessThanOrEqual(200);
    expect(out.length).toBeLessThan(80);
  });

  it("is empty for blank or code-only text", () => {
    expect(previewOfAnswer("  \n ")).toBe("");
    expect(previewOfAnswer("```\nonly code\n```")).toBe("");
  });
});

describe("previewOfMessages", () => {
  it("takes the newest assistant message with visible text, never tool or control output", () => {
    expect(
      previewOfMessages([
        { role: "assistant", text: "Older answer." },
        { role: "assistant", text: "Newest answer. More." },
        { role: "assistant", text: "Harness note", audience: "control" },
        { role: "tool", text: "tool chatter" },
        { role: "assistant", text: "  " }
      ])
    ).toBe("Newest answer. More.");
    expect(previewOfMessages([{ role: "user", text: "hi" }])).toBeNull();
  });
});

describe("the stored preview of a chat", () => {
  const previousHome = process.env.HOME;
  const root = "/tmp/preview-project";

  beforeEach(async () => {
    process.env.HOME = await makeTempDir("mokun-session-preview-");
    await mkdir(getSessionsDir(), { recursive: true });
  });

  afterEach(() => {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
  });

  const rowOf = (id: string): SessionMeta | undefined =>
    listSessions(root).find((row) => row.id === id);

  it("rides on the list row and follows the newest answer", () => {
    const messages = [
      { role: "user", text: "Check the invoice please.", createdAt: 1 },
      { role: "assistant", text: "Found two gaps in **the rent**.", createdAt: 2 }
    ];
    saveSession("preview-chat", { messages }, defaultSettings, root);
    expect(rowOf("preview-chat")?.preview).toBe("Found two gaps in the rent.");

    saveSession(
      "preview-chat",
      {
        messages: [
          ...messages,
          { role: "user", text: "And the totals?", createdAt: 3 },
          { role: "assistant", text: "Totals match.", createdAt: 4 }
        ]
      },
      defaultSettings,
      root
    );
    expect(rowOf("preview-chat")?.preview).toBe("Totals match.");
  });

  it("survives a rename and is absent before the first answer", () => {
    saveSession(
      "no-answer",
      { messages: [{ role: "user", text: "Anyone there?", createdAt: 1 }] },
      defaultSettings,
      root
    );
    expect(rowOf("no-answer")).toBeDefined();
    expect(rowOf("no-answer")).not.toHaveProperty("preview");

    saveSession(
      "answered",
      {
        messages: [
          { role: "user", text: "Hello", createdAt: 1 },
          { role: "assistant", text: "Hello back.", createdAt: 2 }
        ]
      },
      defaultSettings,
      root
    );
    renameSession("answered", "Greeting");
    expect(rowOf("answered")).toMatchObject({ title: "Greeting", preview: "Hello back." });
  });
});
