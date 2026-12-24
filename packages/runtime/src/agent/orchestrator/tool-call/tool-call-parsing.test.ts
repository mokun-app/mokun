import { describe, expect, it } from "vitest";

import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import { renderSessionMessage } from "../../session/session-messages.js";
import {
  lastUserAuthoredText,
  lastUserMessageText,
  messagesSinceLastUser,
  readTargetPaths
} from "./tool-call-parsing.js";

describe("lastUserAuthoredText", () => {
  const fromPeer = renderSessionMessage("Bump the schema version.", {
    sessionId: "sess-peer",
    hop: 1
  });

  it("is the latest user message when the user wrote it", () => {
    const history: ProviderMessage[] = [
      { role: "user", content: "Fix the flaky retry test" },
      { role: "assistant", content: "On it." },
      { role: "user", content: "Also check the timeout" }
    ];

    expect(lastUserAuthoredText(history)).toBe("Also check the timeout");
  });

  it("sets no brief when another session's message is the latest user message", () => {
    const history: ProviderMessage[] = [
      { role: "user", content: "Fix the flaky retry test" },
      { role: "assistant", content: "Done." },
      { role: "user", content: fromPeer }
    ];

    expect(lastUserAuthoredText(history)).toBe("");
    // Retrieval-style readers still see the text — it informs.
    expect(lastUserMessageText(history)).toBe(fromPeer);
  });
});

describe("readTargetPaths", () => {
  const read = (args: unknown) => readTargetPaths("workspace_read", JSON.stringify(args));

  it("reads path, the file alias and the file part of a ref", () => {
    expect(read({ path: " src/a.ts " })).toEqual(["src/a.ts"]);
    expect(read({ file: "src/a.ts" })).toEqual(["src/a.ts"]);
    expect(read({ ref: "uploads/cur/sales.csv#Sheet1!A1:C5" })).toEqual(["uploads/cur/sales.csv"]);
  });

  it("lists every paths entry, capped like the tool, and lets a list replace the path", () => {
    const many = ["a", "b", "c", "d", "e", "f", "g"];
    expect(read({ paths: many })).toEqual(["a", "b", "c", "d", "e"]);
    expect(read({ path: "z", paths: ["a", "b"] })).toEqual(["a", "b"]);
    expect(read({ path: ".", paths: ["a"] })).toEqual(["a"]);
    expect(read({ paths: '["a","b"]' })).toEqual(["a", "b"]);
  });

  it("is empty for a pathless call and for unparseable arguments", () => {
    expect(read({ limit: 20 })).toEqual([]);
    expect(readTargetPaths("workspace_read", "not json")).toEqual([]);
  });

  it("reads the file of run_analysis", () => {
    expect(readTargetPaths("run_analysis", '{"file":"data/x.csv"}')).toEqual(["data/x.csv"]);
  });
});

describe("messagesSinceLastUser", () => {
  it("returns what followed the latest user message, or everything without one", () => {
    const rows = [
      { role: "tool", content: "old" },
      { role: "user", content: "first" },
      { role: "tool", content: "mid" },
      { role: "user", content: "second" },
      { role: "tool", content: "new" }
    ];
    expect(messagesSinceLastUser(rows).map((m) => m.content)).toEqual(["new"]);
    expect(messagesSinceLastUser(rows.slice(0, 1))).toEqual(rows.slice(0, 1));
    expect(messagesSinceLastUser(rows.slice(0, 4))).toEqual([]);
  });
});
