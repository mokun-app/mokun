import fs from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";

import { ImportSession } from "./import-preview.js";
import { handleImportAction } from "../ipc/processors/import-processor.js";
import type { IpcServerDeps } from "../ipc/ipc-server-deps.js";
import { leftOutOf } from "./import-bundle.js";
import { readImport } from "./import-read.js";

interface NodeSpec {
  parent: string | null;
  role: string;
  content: unknown;
  children?: string[];
  timestamp?: number;
  files?: unknown[];
}

/** A chat row as `GET /chats/all` returns it: seconds timestamps, history tree beside a flat list. */
function chatRow(
  id: string,
  title: string,
  nodes: Record<string, NodeSpec>,
  currentId: string | null
) {
  const messages = Object.fromEntries(
    Object.entries(nodes).map(([nodeId, node]) => [
      nodeId,
      {
        id: nodeId,
        parentId: node.parent,
        childrenIds: node.children ?? [],
        role: node.role,
        content: node.content,
        timestamp: node.timestamp,
        ...(node.files ? { files: node.files } : {}),
        ...(node.role === "assistant" ? { model: "llama3", modelName: "Llama 3", done: true } : {})
      }
    ])
  );
  return {
    id,
    user_id: "u-1",
    title,
    chat: {
      id: "",
      title,
      models: ["llama3"],
      params: {},
      history: { messages, currentId },
      tags: []
    },
    updated_at: 1_730_000_900,
    created_at: 1_730_000_000,
    share_id: null,
    archived: false,
    pinned: false,
    meta: {},
    folder_id: null
  };
}

const BRANCHED = chatRow(
  "c1",
  "Pasta timing",
  {
    m1: {
      parent: null,
      role: "user",
      content: "How long to boil pasta?",
      children: ["m2", "m3"],
      timestamp: 1_730_000_001
    },
    m2: { parent: "m1", role: "assistant", content: "DISCARDED", timestamp: 1_730_000_003 },
    m3: {
      parent: "m1",
      role: "assistant",
      content:
        '<details type="reasoning" done="true" duration="2"><summary>Thought for 2 seconds</summary>\n> thinking</details>\nNine minutes.',
      timestamp: 1_730_000_005
    }
  },
  "m3"
);

function write(dir: string, name: string, value: unknown): string {
  const target = path.join(dir, name);
  fs.writeFileSync(target, JSON.stringify(value));
  return target;
}

describe("Open WebUI export", () => {
  it("reads the Data Controls export: the current branch, seconds as milliseconds", () => {
    const dir = makeTempDirSync("mokun-owui-");
    const file = write(dir, "chat-export-1730000000000.json", [BRANCHED]);
    const bundle = readImport({ kind: "paths", paths: [file] });
    expect(bundle.app).toBe("open-webui");
    const [chat] = bundle.conversations;
    expect(chat).toMatchObject({
      id: "c1",
      title: "Pasta timing",
      createdAt: 1_730_000_000_000,
      updatedAt: 1_730_000_900_000
    });
    expect(chat?.messages).toEqual([
      { role: "user", text: "How long to boil pasta?", createdAt: 1_730_000_001_000 },
      { role: "assistant", text: "Nine minutes.", createdAt: 1_730_000_005_000 }
    ]);
  });

  it("reads a single exported chat, whether wrapped in an array or bare", () => {
    const dir = makeTempDirSync("mokun-owui-");
    const wrapped = write(dir, "chat-export-1.json", [BRANCHED]);
    const bare = write(dir, "chat-Pasta.json", BRANCHED);
    for (const file of [wrapped, bare]) {
      expect(readImport({ kind: "paths", paths: [file] }).conversations).toHaveLength(1);
    }
  });

  it("reads the same export from a zip", () => {
    const dir = makeTempDirSync("mokun-owui-");
    const zip = path.join(dir, "export.zip");
    fs.writeFileSync(zip, zipSync({ "chat-export-1.json": strToU8(JSON.stringify([BRANCHED])) }));
    const bundle = readImport({ kind: "paths", paths: [zip] });
    expect(bundle.conversations[0]?.messages).toHaveLength(2);
  });

  it("follows the newest leaf when the tree names no current message", () => {
    const dir = makeTempDirSync("mokun-owui-");
    const row = chatRow(
      "c2",
      "No pointer",
      {
        a: {
          parent: null,
          role: "user",
          content: "Hi",
          children: ["b", "c"],
          timestamp: 1_730_000_010
        },
        b: { parent: "a", role: "assistant", content: "Old answer", timestamp: 1_730_000_011 },
        c: { parent: "a", role: "assistant", content: "Newest answer", timestamp: 1_730_000_020 }
      },
      null
    );
    const bundle = readImport({ kind: "paths", paths: [write(dir, "c.json", [row])] });
    expect(bundle.conversations[0]?.messages.map((m) => m.text)).toEqual(["Hi", "Newest answer"]);
  });

  it("reads an older export that has only a flat messages list", () => {
    const dir = makeTempDirSync("mokun-owui-");
    const row = {
      id: "old",
      title: "Legacy",
      chat: {
        title: "Legacy",
        messages: [
          { role: "system", content: "Be brief." },
          { role: "user", content: "Capital of Peru?", timestamp: 1_700_000_001 },
          { role: "assistant", content: "Lima.", timestamp: 1_700_000_002 }
        ]
      },
      created_at: 1_700_000_000,
      updated_at: 1_700_000_003
    };
    const bundle = readImport({ kind: "paths", paths: [write(dir, "c.json", [row])] });
    expect(bundle.conversations[0]?.messages.map((m) => m.role)).toEqual(["user", "assistant"]);
  });

  it("counts attachments left behind and skips empty and odd rows", () => {
    const dir = makeTempDirSync("mokun-owui-");
    const withFiles = chatRow(
      "c3",
      "Photo",
      {
        a: {
          parent: null,
          role: "user",
          content: "What is this?",
          children: ["b"],
          files: [
            { type: "image", url: "data:image/png;base64,AAAA" },
            { type: "file", name: "n.pdf" }
          ]
        },
        b: { parent: "a", role: "assistant", content: "A lighthouse." }
      },
      "b"
    );
    const empty = chatRow("c4", "Empty", {}, null);
    const file = write(dir, "c.json", [withFiles, empty, "junk", null]);
    const bundle = readImport({ kind: "paths", paths: [file] });
    expect(bundle.conversations.map((c) => c.id)).toEqual(["c3"]);
    expect(bundle.skipped).toBe(2);
    expect(leftOutOf(bundle)).toEqual({ images: 1, files: 1, chats: 0 });
  });

  it("previews through the IPC import processor", async () => {
    const dir = makeTempDirSync("mokun-owui-");
    write(dir, "chat-export-1.json", [BRANCHED]);
    const context = {
      deps: { store: { getState: () => ({ activeModel: "" }) } } as unknown as IpcServerDeps,
      session: new ImportSession(),
      broadcastState: vi.fn(),
      broadcastSessionListUpdated: vi.fn()
    };
    const result = await handleImportAction(context, "previewImport", {
      paths: [dir],
      sort: false
    });
    expect(result).toMatchObject({
      result: { success: true, app: "open-webui", looseConversations: { count: 1 } }
    });
  });
});
