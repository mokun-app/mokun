import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import {
  CHAT_PROJECT_INDEX_READABLE_VERSIONS,
  CHAT_PROJECT_INDEX_SCHEMA_VERSION,
  chatDeliverableScope,
  chatProjectLibraryRoot,
  chatProjectRootOf,
  chatSessionRoot,
  ensureChatSessionRoot
} from "./chat-session-layout.js";

describe("chat session layout", () => {
  it("roots a session under <project>/chats/<sessionId> and the library under <project>/library", () => {
    expect(chatSessionRoot("/p", "sess-1")).toBe(path.resolve("/p/chats/sess-1"));
    expect(chatProjectLibraryRoot("/p")).toBe(path.resolve("/p/library"));
  });

  it("rejects session ids that would escape the chats folder", () => {
    expect(() => chatSessionRoot("/p", "../evil")).toThrow();
    expect(chatDeliverableScope("../evil")).toBeNull();
    expect(chatDeliverableScope(" sess-1 ")).toEqual({ sessionId: "sess-1" });
  });

  it("creates the session folders only when asked — never a legacy project-level artifacts/", () => {
    const project = makeTempDirSync("mokun-layout-");
    const root = ensureChatSessionRoot(project, "sess-1");
    expect(fs.existsSync(path.join(root, "artifacts"))).toBe(true);
    expect(fs.existsSync(path.join(root, "skill_output", "tmp"))).toBe(true);
    expect(fs.readdirSync(path.join(root, "uploads"))).toEqual([]);
    expect(fs.existsSync(path.join(project, "artifacts"))).toBe(false);
  });

  it("never moves project-level files into a session folder", () => {
    const project = makeTempDirSync("mokun-layout-legacy-");
    fs.mkdirSync(path.join(project, "artifacts", "old"), { recursive: true });
    fs.writeFileSync(path.join(project, "artifacts", "old", "index.html"), "<html></html>");
    const root = ensureChatSessionRoot(project, "fresh-chat");
    expect(fs.readdirSync(path.join(root, "artifacts"))).toEqual([]);
    expect(fs.existsSync(path.join(project, "artifacts", "old", "index.html"))).toBe(true);
  });

  it("maps a session root back to its chat project (manifest present)", () => {
    const project = makeTempDirSync("mokun-layout-project-");
    const session = chatSessionRoot(project, "sess-1");
    expect(chatProjectRootOf(session)).toBe(session);
    fs.writeFileSync(path.join(project, ".mokun-chat-project.json"), "{}");
    expect(chatProjectRootOf(session)).toBe(path.resolve(project));
    expect(chatProjectRootOf(project)).toBe(path.resolve(project));
  });
});

describe("chat project index schema", () => {
  it("the version the writer stamps is one the deletion reader accepts", () => {
    expect(CHAT_PROJECT_INDEX_READABLE_VERSIONS).toContain(CHAT_PROJECT_INDEX_SCHEMA_VERSION);
  });
});
