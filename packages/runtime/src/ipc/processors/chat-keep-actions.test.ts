import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { CheckpointManager } from "../../checkpoints/checkpoint-manager.js";
import { findLibraryCopyPairs } from "../../chat/chat-keep-reconcile.js";
import { copyArtifactUnit } from "../../design/design-unit-copy.js";
import { keptLocation } from "../../workspace/chat-kept.js";
import { chatProjectLibraryRoot, chatSessionRoot } from "../../workspace/chat-session-layout.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { keepAction, mergeCopiesAction, removeEntryAction } from "./chat-keep-actions.js";
import { listDeletedFiles } from "../../chat/library-deleted.js";
import { resolveArtifactFile } from "../artifact-files.js";

function write(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

/** A live chat `sess-a` of a project, with the checkpoint manager the runtime gives it. */
function setup(generating = false) {
  const project = makeTempDirSync("chat-keep-actions-");
  const session = chatSessionRoot(project, "sess-a");
  const library = chatProjectLibraryRoot(project);
  const checkpoints = new CheckpointManager(session, "sess-a");
  const notified: string[][] = [];
  const deps = {
    workspaceRoot: project,
    store: { getState: () => ({ sessionId: "sess-a", generating, isLoading: false }) },
    checkpointManager: checkpoints,
    notifyWorkspaceFilesChanged: (paths: string[]) => notified.push(paths)
  } as unknown as IpcServerDeps;
  return { project, session, library, checkpoints, deps, notified };
}

describe("keep as the chat's checkpoint sees it", () => {
  beforeEach(() => {
    vi.stubEnv("HOME", makeTempDirSync("chat-keep-actions-home-"));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("answers the new and the old ref, notifies both places and serves the old ref", () => {
    const s = setup();
    write(path.join(s.session, "artifacts", "dash", "dash.html"), "v1");
    const answer = keepAction(s.deps, [s.project], "sess-a", "artifacts/dash/dash.html");
    expect(answer.result).toMatchObject({
      success: true,
      path: "library/dash/dash.html",
      oldPath: "artifacts/dash/dash.html",
      updated: false
    });
    expect(s.notified.flat().sort()).toEqual(
      [
        path.join(s.library, "dash", "dash.html"),
        path.join(s.session, "artifacts", "dash", "dash.html")
      ].sort()
    );
    expect(
      resolveArtifactFile({ projectRoots: [s.project] }, "sess-a", "artifacts/dash/dash.html")
    ).toBe(path.join(s.library, "dash", "dash.html"));
  });

  it("stays kept when the agent's run is rewound and comes back by undoing the keep", () => {
    const s = setup();
    const page = path.join(s.session, "artifacts", "dash", "dash.html");
    write(page, "v1");
    const runId = s.checkpoints.beginRun("edit the dashboard");
    s.checkpoints.recordBeforeWrite("artifacts/dash/dash.html");
    fs.writeFileSync(page, "v2");
    keepAction(s.deps, [s.project], "sess-a", "artifacts/dash/dash.html");
    expect(fs.existsSync(path.join(s.library, "dash", "dash.html"))).toBe(true);

    const keep = s.checkpoints.listRuns()[0]!;
    expect(keep).toMatchObject({ user: true, label: "Save to the project" });

    s.checkpoints.rewindTo(runId);

    expect(fs.existsSync(page)).toBe(false);
    expect(fs.readFileSync(path.join(s.library, "dash", "dash.html"), "utf8")).toBe("v2");

    const undone = s.checkpoints.revertFile(keep.runId, "artifacts/dash");
    expect("error" in undone ? undone.error : "ok").toBe("ok");
    expect(fs.readFileSync(page, "utf8")).toBe("v2");
    expect(fs.existsSync(path.join(s.library, "dash"))).toBe(false);
    expect(keptLocation(s.session, "artifacts/dash/dash.html")).toBeNull();
  });

  it("restores an older write of the old path into the kept file, never as a ghost unit", () => {
    const s = setup();
    const page = path.join(s.session, "artifacts", "dash", "dash.html");
    write(page, "v1");
    const edit = s.checkpoints.beginRun("edit");
    s.checkpoints.recordBeforeWrite("artifacts/dash/dash.html");
    fs.writeFileSync(page, "v2");
    s.checkpoints.beginRun("keep");
    keepAction(s.deps, [s.project], "sess-a", "artifacts/dash/dash.html");
    const kept = path.join(s.library, "dash", "dash.html");

    const outcome = s.checkpoints.revertFile(edit, "artifacts/dash/dash.html");

    expect(fs.existsSync(path.join(s.session, "artifacts", "dash"))).toBe(false);
    expect("error" in outcome ? outcome.error : "ok").toBe("ok");
    expect(fs.readFileSync(kept, "utf8")).toBe("v1");
  });

  it("deletes a kept file into the deleted store through the checkpoint and forgets the record", () => {
    const s = setup();
    write(path.join(s.session, "artifacts", "dash", "dash.html"), "v1");
    keepAction(s.deps, [s.project], "sess-a", "artifacts/dash/dash.html");

    removeEntryAction(s.deps, s.project, "sess-a", "library/dash/dash.html");

    expect(fs.existsSync(path.join(s.library, "dash"))).toBe(false);
    expect(keptLocation(s.session, "artifacts/dash/dash.html")).toBeNull();
    expect(listDeletedFiles(s.project)).toMatchObject([{ ref: "library/dash", keptBy: "sess-a" }]);
    // Recoverable twice over: undoing that change brings the whole entry back (the store keeps no stale row).
    const removal = s.checkpoints.listRuns()[0]!;
    expect(removal).toMatchObject({ user: true, label: "Delete from the project library" });
    s.checkpoints.rewindTo(removal.runId);
    expect(fs.existsSync(path.join(s.library, "dash", "dash.html"))).toBe(true);
    expect(listDeletedFiles(s.project)).toEqual([]);
  });

  it("records a keep made while the agent works beside the agent's run", () => {
    const s = setup(true);
    write(path.join(s.session, "artifacts", "dash", "dash.html"), "v1");
    write(path.join(s.session, "artifacts", "note", "note.md"), "n1");
    const agent = s.checkpoints.beginRun("write a note");
    s.checkpoints.recordBeforeWrite("artifacts/note/note.md");
    fs.writeFileSync(path.join(s.session, "artifacts", "note", "note.md"), "n2");

    keepAction(s.deps, [s.project], "sess-a", "artifacts/dash/dash.html");
    s.checkpoints.rewindTo(agent);

    expect(fs.existsSync(path.join(s.library, "dash", "dash.html"))).toBe(true);
    expect(fs.readFileSync(path.join(s.session, "artifacts", "note", "note.md"), "utf8")).toBe(
      "n1"
    );
  });
});

describe("merging copies over IPC", () => {
  beforeEach(() => {
    vi.stubEnv("HOME", makeTempDirSync("chat-keep-actions-home-"));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function copyOf(s: ReturnType<typeof setup>, name: string): void {
    copyArtifactUnit(s.session, `artifacts/${name}`, path.join(s.library, name), {
      source: { kind: "chat", sessionId: "sess-a", ref: `artifacts/${name}` },
      target: { kind: "library", ref: `library/${name}` }
    });
  }

  it("merges an identical pair, reports a differing one and does nothing the second time", () => {
    const s = setup();
    write(path.join(s.session, "artifacts", "same", "same.html"), "s");
    write(path.join(s.session, "artifacts", "edit", "edit.html"), "e1");
    copyOf(s, "same");
    copyOf(s, "edit");
    write(path.join(s.session, "artifacts", "edit", "edit.html"), "e2");

    const first = mergeCopiesAction(s.deps, s.project).result;
    expect(first).toMatchObject({
      success: true,
      merged: 1,
      differing: [{ sessionId: "sess-a", unit: "artifacts/edit", libraryRef: "library/edit" }]
    });
    expect(fs.existsSync(path.join(s.session, "artifacts", "same"))).toBe(false);
    expect(fs.existsSync(path.join(s.library, "same", "same.html"))).toBe(true);
    expect(fs.readFileSync(path.join(s.session, "artifacts", "edit", "edit.html"), "utf8")).toBe(
      "e2"
    );
    expect(fs.readFileSync(path.join(s.library, "edit", "edit.html"), "utf8")).toBe("e1");

    expect(mergeCopiesAction(s.deps, s.project).result).toMatchObject({ merged: 0 });
    expect(findLibraryCopyPairs(s.project)).toHaveLength(1);
  });

  it("refuses while a chat of an identical pair is generating and changes nothing", () => {
    const s = setup(true);
    write(path.join(s.session, "artifacts", "same", "same.html"), "s");
    copyOf(s, "same");
    expect(mergeCopiesAction(s.deps, s.project).result).toMatchObject({ success: false });
    expect(fs.existsSync(path.join(s.session, "artifacts", "same", "same.html"))).toBe(true);
  });
});
