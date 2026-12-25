import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { listChatFiles, listProjectArtifacts, resolveChatFileRef } from "./chat-files.js";
import { keepChatArtifact } from "./chat-keep.js";
import { readKeptMoves } from "./chat-kept.js";
import { chatProjectLibraryRoot, chatSessionRoot } from "./chat-session-layout.js";
import {
  DELETED_FILES_DIR,
  DELETED_RETENTION_MS,
  deletedStoreRoot,
  listDeletedFiles,
  purgeDeletedFile
} from "./library-deleted.js";
import { removeChatLibraryEntry, restoreDeletedLibraryEntry } from "./library-remove.js";
import { removeChatSessionTrees } from "../agent/session/project-deletion.js";
import { mokunConfigDir } from "../utils/config-dir.js";
import {
  buildWorkspaceGrants,
  tryResolveGrantedReadPath
} from "../tools/definitions/handlers/sandbox-roots.js";

function write(file: string, content = "x"): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function project() {
  const root = makeTempDirSync("mokun-library-remove-");
  return { root, session: chatSessionRoot(root, "sess-a"), library: chatProjectLibraryRoot(root) };
}

describe("deleting a library entry", () => {
  beforeEach(() => {
    vi.stubEnv("HOME", makeTempDirSync("mokun-library-remove-home-"));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("moves the whole entry into the deleted store and nothing else", () => {
    const p = project();
    write(path.join(p.library, "x", "x.html"));
    write(path.join(p.library, "y", "y.html"));
    const record = removeChatLibraryEntry(p.root, "sess-a", "library/x/x.html");

    expect(fs.existsSync(path.join(p.library, "x"))).toBe(false);
    expect(fs.existsSync(path.join(p.library, "y", "y.html"))).toBe(true);
    expect(listDeletedFiles(p.root)).toEqual([record]);
    expect(record).toMatchObject({ ref: "library/x", name: "x" });
    expect(() => removeChatLibraryEntry(p.root, "sess-a", "library")).toThrow();
    expect(() => removeChatLibraryEntry(p.root, "sess-a", "artifacts/x.html")).toThrow();
  });

  it("hands the move to the mover it is given and fails whole when that fails", () => {
    const p = project();
    write(path.join(p.library, "x", "x.html"));
    const seen: string[] = [];
    removeChatLibraryEntry(p.root, "sess-a", "library/x/x.html", (from) => seen.push(from));
    expect(seen).toEqual([path.join(p.library, "x")]);
    expect(fs.existsSync(path.join(p.library, "x"))).toBe(true);

    expect(() =>
      removeChatLibraryEntry(p.root, "sess-a", "library/x/x.html", () => {
        throw new Error("disk full");
      })
    ).toThrow("disk full");
    expect(fs.existsSync(path.join(p.library, "x", "x.html"))).toBe(true);
    // The earlier no-op move left a record without files; the failed delete swept it and left none of its own.
    expect(fs.readdirSync(deletedStoreRoot(p.root))).toEqual([]);
  });

  it("restores a kept file at its ref with the keeping chat's redirect", () => {
    const p = project();
    write(path.join(p.session, "artifacts", "dash", "dash.html"), "v1");
    keepChatArtifact(p.root, "sess-a", "artifacts/dash/dash.html");
    const record = removeChatLibraryEntry(p.root, "sess-b", "library/dash/dash.html");
    expect(record).toMatchObject({
      keptBy: "sess-a",
      origin: { kind: "chat", sessionId: "sess-a" }
    });
    expect(readKeptMoves(p.session)).toEqual([]);
    expect(resolveChatFileRef(p.root, "sess-a", "artifacts/dash/dash.html").area).toBe("session");

    const restored = restoreDeletedLibraryEntry(p.root, record.id);

    expect(restored).toMatchObject({ ref: "library/dash", renamed: false, redirected: true });
    expect(fs.readFileSync(path.join(p.library, "dash", "dash.html"), "utf8")).toBe("v1");
    expect(resolveChatFileRef(p.root, "sess-a", "artifacts/dash/dash.html")).toMatchObject({
      area: "library",
      ref: "library/dash/dash.html"
    });
    expect(listDeletedFiles(p.root)).toEqual([]);
  });

  it("restores under a -N name when the ref was taken, and without a redirect when the chat is gone", () => {
    const p = project();
    write(path.join(p.session, "artifacts", "dash", "dash.html"), "v1");
    keepChatArtifact(p.root, "sess-a", "artifacts/dash/dash.html");
    const record = removeChatLibraryEntry(p.root, "sess-b", "library/dash/dash.html");
    write(path.join(p.library, "dash", "other.html"), "new owner");
    removeChatSessionTrees([p.session], mokunConfigDir());

    const restored = restoreDeletedLibraryEntry(p.root, record.id);

    expect(restored).toMatchObject({ ref: "library/dash-2", renamed: true, redirected: false });
    expect(fs.readFileSync(path.join(p.library, "dash-2", "dash.html"), "utf8")).toBe("v1");
    expect(fs.readFileSync(path.join(p.library, "dash", "other.html"), "utf8")).toBe("new owner");
  });

  it("purges one entry on request and the others past the retention, lazily", () => {
    const p = project();
    write(path.join(p.library, "old", "a.html"));
    write(path.join(p.library, "new", "b.html"));
    write(path.join(p.library, "gone", "c.html"));
    const old = removeChatLibraryEntry(p.root, "sess-a", "library/old/a.html");
    const recent = removeChatLibraryEntry(p.root, "sess-a", "library/new/b.html");
    const explicit = removeChatLibraryEntry(p.root, "sess-a", "library/gone/c.html");

    expect(purgeDeletedFile(p.root, explicit.id)).toBe(true);
    expect(purgeDeletedFile(p.root, explicit.id)).toBe(false);
    const later = Date.parse(old.deletedAt) + DELETED_RETENTION_MS + 60_000;
    // Nothing ran on a timer: the entry is still on disk until a list or delete looks.
    expect(fs.readdirSync(deletedStoreRoot(p.root)).length).toBe(2);
    expect(
      listDeletedFiles(p.root, Date.parse(old.deletedAt) + DELETED_RETENTION_MS - 1)
    ).toHaveLength(2);
    expect(listDeletedFiles(p.root, later).map((row) => row.id)).toEqual([]);
    expect(fs.readdirSync(deletedStoreRoot(p.root))).toEqual([]);
    expect(recent.id).not.toBe(old.id);
  });

  it("keeps the store out of every listing and refuses to restore what a rewind moved back", () => {
    const p = project();
    write(path.join(p.library, "x", "x.html"));
    write(path.join(p.session, "artifacts", "keep.html"));
    const record = removeChatLibraryEntry(p.root, "sess-a", "library/x/x.html");

    expect(listChatFiles(p.root, "sess-a").entries.map((entry) => entry.path)).toEqual([
      "artifacts/keep.html"
    ]);
    expect(
      listProjectArtifacts([{ projectId: "p", projectRoot: p.root }]).entries.map((e) => e.path)
    ).toEqual(["artifacts/keep.html"]);
    expect(() =>
      resolveChatFileRef(p.root, "sess-a", `${DELETED_FILES_DIR}/${record.id}`)
    ).toThrow();

    // A rewind moved the entry back out of the store: the record has nothing to restore.
    fs.renameSync(
      path.join(deletedStoreRoot(p.root), record.id, "entry"),
      path.join(p.library, "x")
    );
    expect(() => restoreDeletedLibraryEntry(p.root, record.id)).toThrow("no longer available");
    expect(listDeletedFiles(p.root)).toEqual([]);
  });

  it("is outside every grant a chat of the project has", () => {
    const p = project();
    write(path.join(p.library, "x", "x.html"));
    const record = removeChatLibraryEntry(p.root, "sess-a", "library/x/x.html");
    const grants = buildWorkspaceGrants({
      projectLibrary: p.library,
      readOnlyRoots: [path.join(p.root, "documents")]
    });
    const stored = path.join(deletedStoreRoot(p.root), record.id, "entry", "x.html");

    expect(fs.existsSync(stored)).toBe(true);
    expect(tryResolveGrantedReadPath(stored, { workspaceRoot: p.session, grants })).toBeNull();
    expect(
      tryResolveGrantedReadPath(deletedStoreRoot(p.root), { workspaceRoot: p.session, grants })
    ).toBeNull();
  });
});
