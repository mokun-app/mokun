import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { copyArtifactUnit } from "../design/design-unit-copy.js";
import { listChatArtifactPreviews, listProjectArtifactPreviews } from "./chat-artifact-previews.js";
import { resolveChatFileRef } from "./chat-files.js";
import { keepChatArtifact } from "./chat-keep.js";
import { chatProjectLibraryRoot, chatSessionRoot } from "../workspace/chat-session-layout.js";

function write(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function project() {
  const root = makeTempDirSync("mokun-previews-kept-");
  return { root, library: chatProjectLibraryRoot(root), session: chatSessionRoot(root, "sess-a") };
}

describe("previews of kept pages", () => {
  beforeEach(() => {
    vi.stubEnv("HOME", makeTempDirSync("mokun-previews-kept-home-"));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("lists a kept folder unit for its chat and once project-wide, and its ref opens", () => {
    const p = project();
    write(path.join(p.session, "artifacts", "dash", "dash.html"), "<title>Dash</title>");
    write(path.join(p.session, "artifacts", "plain.html"), "<title>Plain</title>");
    keepChatArtifact(p.root, "sess-a", "artifacts/dash/dash.html");
    keepChatArtifact(p.root, "sess-a", "artifacts/plain.html");

    const own = listChatArtifactPreviews(p.root, "sess-a").units;
    expect(own.map((unit) => unit.unit).sort()).toEqual(["artifacts/dash", "artifacts/plain.html"]);
    const dash = own.find((unit) => unit.unit === "artifacts/dash")!;
    expect(dash.pages[0]).toMatchObject({ ref: "artifacts/dash/dash.html", title: "Dash" });
    expect(dash.pages[0]!.absolutePath).toBe(path.join(p.library, "dash", "dash.html"));
    expect(resolveChatFileRef(p.root, "sess-a", dash.pages[0]!.ref).abs).toBe(
      dash.pages[0]!.absolutePath
    );

    const all = listProjectArtifactPreviews(p.root, { viewerSessionId: "sess-b" }).units;
    const pages = all.flatMap((unit) => unit.pages.map((page) => page.absolutePath));
    expect(pages).toHaveLength(new Set(pages).size);
    expect(all.map((unit) => `${unit.sessionId}:${unit.unit}`).sort()).toEqual([
      "sess-a:artifacts/dash",
      "sess-a:artifacts/plain.html"
    ]);
  });

  it("lists a library page whose keeping chat is gone under the asking chat, with a library ref", () => {
    const p = project();
    write(path.join(p.session, "artifacts", "dash", "dash.html"), "<title>Dash</title>");
    keepChatArtifact(p.root, "sess-a", "artifacts/dash/dash.html");
    fs.rmSync(p.session, { recursive: true, force: true });
    write(path.join(p.library, "uploaded", "index.html"), "<title>Own</title>");

    expect(listProjectArtifactPreviews(p.root).units).toEqual([]);
    const all = listProjectArtifactPreviews(p.root, { viewerSessionId: "sess-b" }).units;
    expect(all.map((unit) => `${unit.sessionId}:${unit.unit}`).sort()).toEqual([
      "sess-b:library/dash",
      "sess-b:library/uploaded"
    ]);
    const page = all.find((unit) => unit.unit === "library/uploaded")!.pages[0]!;
    expect(resolveChatFileRef(p.root, "sess-b", page.ref).abs).toBe(page.absolutePath);
  });

  it("attributes an orphaned library page to the project's first chat, whoever asks", () => {
    const p = project();
    write(
      path.join(chatSessionRoot(p.root, "sess-c"), "artifacts", "x", "x.html"),
      "<title>X</title>"
    );
    write(path.join(p.library, "uploaded", "index.html"), "<title>Own</title>");

    const owners = (viewer: string) =>
      listProjectArtifactPreviews(p.root, { viewerSessionId: viewer })
        .units.map((unit) => `${unit.sessionId}:${unit.unit}`)
        .sort();
    expect(owners("sess-b")).toEqual(["sess-c:artifacts/x", "sess-c:library/uploaded"]);
    expect(owners("sess-d")).toEqual(owners("sess-b"));
  });

  it("does not list an older copy of a unit its chat still holds a second time", () => {
    const p = project();
    write(path.join(p.session, "artifacts", "dash", "dash.html"), "<title>Dash</title>");
    copyArtifactUnit(p.session, "artifacts/dash", path.join(p.library, "dash"), {
      source: { kind: "chat", sessionId: "sess-a", ref: "artifacts/dash" },
      target: { kind: "library", ref: "library/dash" }
    });

    const all = listProjectArtifactPreviews(p.root, { viewerSessionId: "sess-a" }).units;
    expect(all.map((unit) => unit.unit)).toEqual(["artifacts/dash"]);
  });
});
