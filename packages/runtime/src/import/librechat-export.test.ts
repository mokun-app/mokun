import fs from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { readImport } from "./import-read.js";

const NO_PARENT = "00000000-0000-0000-0000-000000000000";

type Msg = Record<string, unknown>;

function msg(
  id: string,
  parent: string,
  user: boolean,
  text: string,
  at: string,
  extra: Msg = {}
): Msg {
  return {
    messageId: id,
    parentMessageId: parent,
    conversationId: "c1",
    sender: user ? "User" : "GPT-4o",
    isCreatedByUser: user,
    text,
    endpoint: "openAI",
    model: "gpt-4o",
    createdAt: at,
    updatedAt: at,
    ...extra
  };
}

function convo(id: string, title: string, rest: Msg): Msg {
  return {
    conversationId: id,
    endpoint: "openAI",
    title,
    exportAt: "2026-03-02T10:00:00.000Z",
    branches: false,
    recursive: false,
    ...rest
  };
}

function write(dir: string, name: string, value: unknown): string {
  const target = path.join(dir, name);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, JSON.stringify(value));
  return target;
}

const flat = convo("c1", "Pasta night", {
  messages: [
    msg("a", NO_PARENT, true, "What pairs with tagliatelle?", "2026-03-01T18:00:00.000Z"),
    msg("b", "a", false, "A slow ragu.", "2026-03-01T18:00:05.000Z")
  ]
});

function texts(paths: string[]) {
  return readImport({ kind: "paths", paths }).conversations.map((c) =>
    c.messages.map((m) => `${m.role}: ${m.text}`)
  );
}

describe("LibreChat export", () => {
  it("reads the flat export and keeps title, order and timestamps", () => {
    const dir = makeTempDirSync("mokun-librechat-");
    const bundle = readImport({ kind: "paths", paths: [write(dir, "Pasta night.json", flat)] });
    expect(bundle.app).toBe("librechat");
    const [c] = bundle.conversations;
    expect(c?.title).toBe("Pasta night");
    expect(c?.messages.map((m) => [m.role, m.text])).toEqual([
      ["user", "What pairs with tagliatelle?"],
      ["assistant", "A slow ragu."]
    ]);
    expect(c?.messages[1]?.createdAt).toBe(Date.parse("2026-03-01T18:00:05.000Z"));
  });

  it("reads the recursive export (messagesTree) and keeps the newest branch", () => {
    const dir = makeTempDirSync("mokun-librechat-");
    const tree = convo("c2", "Regenerated", {
      recursive: true,
      branches: true,
      messagesTree: [
        {
          ...msg("a", NO_PARENT, true, "Name a color.", "2026-03-01T10:00:00.000Z"),
          children: [
            msg("b1", "a", false, "Teal.", "2026-03-01T10:00:02.000Z", { children: [] }),
            {
              ...msg("b2", "a", false, "Ochre.", "2026-03-01T10:00:09.000Z"),
              children: [
                {
                  ...msg("c", "b2", true, "Another?", "2026-03-01T10:01:00.000Z"),
                  children: [
                    msg("d", "c", false, "Plum.", "2026-03-01T10:01:03.000Z", { children: [] })
                  ]
                }
              ]
            }
          ]
        }
      ]
    });
    const bundle = readImport({ kind: "paths", paths: [write(dir, "tree.json", tree)] });
    expect(bundle.app).toBe("librechat");
    expect(bundle.conversations[0]?.messages.map((m) => m.text)).toEqual([
      "Name a color.",
      "Ochre.",
      "Another?",
      "Plum."
    ]);
  });

  it("keeps the newest branch of a flat export that includes variants", () => {
    const dir = makeTempDirSync("mokun-librechat-");
    const file = convo("c3", "Variants", {
      branches: true,
      messages: [
        msg("a", NO_PARENT, true, "Pick a fruit.", "2026-03-01T10:00:00.000Z"),
        msg("b1", "a", false, "Pear.", "2026-03-01T10:00:02.000Z"),
        msg("b2", "a", false, "Fig.", "2026-03-01T10:00:20.000Z")
      ]
    });
    expect(texts([write(dir, "v.json", file)])).toEqual([
      ["user: Pick a fruit.", "assistant: Fig."]
    ]);
  });

  it("reads agent turns whose words live in content parts, skipping thinking and tool calls", () => {
    const dir = makeTempDirSync("mokun-librechat-");
    const file = convo("c4", "Agent run", {
      endpoint: "agents",
      messages: [
        msg("a", NO_PARENT, true, "Weather in Oslo?", "2026-03-01T10:00:00.000Z", {
          content: [{ type: "text", text: "Weather in Oslo?" }]
        }),
        msg("b", "a", false, "", "2026-03-01T10:00:05.000Z", {
          content: [
            { type: "think", think: "Let me look it up." },
            { type: "tool_call", tool_call: { name: "forecast", args: "{}" } },
            { type: "text", text: "Light rain, 4 degrees." },
            { type: "image_file", image_file: { file_id: "f1" } }
          ]
        })
      ]
    });
    expect(texts([write(dir, "agent.json", file)])).toEqual([
      ["user: Weather in Oslo?", "assistant: Light rain, 4 degrees."]
    ]);
  });

  it("reads assistants-API text parts that wrap the words in value", () => {
    const dir = makeTempDirSync("mokun-librechat-");
    const file = convo("c5", "Assistant", {
      messages: [
        msg("a", NO_PARENT, true, "Hi", "2026-03-01T10:00:00.000Z"),
        msg("b", "a", false, "", "2026-03-01T10:00:05.000Z", {
          content: [{ type: "text", text: { value: "Hello there." } }]
        })
      ]
    });
    expect(texts([write(dir, "a.json", file)])).toEqual([["user: Hi", "assistant: Hello there."]]);
  });

  it("keeps errored and unfinished turns that carry text, drops empty ones", () => {
    const dir = makeTempDirSync("mokun-librechat-");
    const file = convo("c6", "Flaky", {
      messages: [
        msg("a", NO_PARENT, true, "Summarize this.", "2026-03-01T10:00:00.000Z", {
          files: [{ file_id: "f", filename: "notes.pdf", type: "application/pdf" }]
        }),
        msg("b", "a", false, "Sure, the document says", "2026-03-01T10:00:05.000Z", {
          unfinished: true
        }),
        msg("c", "b", true, "continue", "2026-03-01T10:00:30.000Z"),
        msg("d", "c", false, "", "2026-03-01T10:00:31.000Z", { error: true })
      ]
    });
    expect(texts([write(dir, "e.json", file)])).toEqual([
      ["user: Summarize this.", "assistant: Sure, the document says", "user: continue"]
    ]);
  });

  it("reads several per-conversation files picked together, in a folder and in a zip", () => {
    const dir = makeTempDirSync("mokun-librechat-");
    const second = convo("c7", "Second", {
      messages: [msg("x", NO_PARENT, true, "Ping", "2026-03-02T09:00:00.000Z")]
    });
    const a = write(dir, "Pasta night.json", flat);
    const b = write(dir, "Second.json", second);
    const together = readImport({ kind: "paths", paths: [a, b] });
    expect(together.app).toBe("librechat");
    expect(together.conversations.map((c) => c.title).sort()).toEqual(["Pasta night", "Second"]);
    expect(readImport({ kind: "paths", paths: [dir] }).conversations).toHaveLength(2);
    const zip = path.join(dir, "export.zip");
    fs.writeFileSync(
      zip,
      zipSync({
        "librechat/Pasta night.json": strToU8(JSON.stringify(flat)),
        "librechat/Second.json": strToU8(JSON.stringify(second))
      })
    );
    const zipped = readImport({ kind: "paths", paths: [zip] });
    expect(zipped.app).toBe("librechat");
    expect(zipped.conversations).toHaveLength(2);
  });
});
