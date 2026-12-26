import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { keepChatArtifact } from "../../../chat/chat-keep.js";
import { chatDeliverableScope } from "../../../workspace/chat-session-layout.js";
import { resolveValidatedWriteTarget } from "../../artifact/write-target.js";
import {
  handleListArtifacts,
  handleReadArtifact,
  handleValidateArtifact
} from "./artifact-read-handlers.js";
import { handleCreateOrUpdateArtifact, handlePatchArtifact } from "./artifact-write-handlers.js";
import { mapReadPath } from "./workspace-read-paths.js";
import { resolveArtifactPath } from "../../artifact/artifact-resolve.js";
import { buildWorkspaceGrants } from "../../sandbox-roots.js";

const PAGE =
  "<!doctype html><html><head><title>Dash</title></head><body><h1>Dash v1</h1></body></html>";

/** A chat that kept `artifacts/dash/dash.html`; the chat is the tools' workspace root. */
function setup() {
  const project = makeTempDirSync("artifact-kept-");
  const session = path.join(project, "chats", "sess-a");
  const library = path.join(project, "library");
  fs.mkdirSync(path.join(session, "artifacts", "dash"), { recursive: true });
  fs.writeFileSync(path.join(session, "artifacts", "dash", "dash.html"), PAGE);
  keepChatArtifact(project, "sess-a", "artifacts/dash/dash.html");
  const kept = path.join(library, "dash", "dash.html");
  const grants = buildWorkspaceGrants({ projectLibrary: library });
  return { project, session, library, kept, roots: { grants } };
}

describe("a chat keeps working on a file it kept", () => {
  beforeEach(() => {
    vi.stubEnv("HOME", makeTempDirSync("artifact-kept-home-"));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("resolves the old ref, the library ref and the absolute path to the kept file", () => {
    const { session, kept, roots } = setup();
    for (const requested of ["artifacts/dash/dash.html", "library/dash/dash.html", kept]) {
      expect(resolveArtifactPath(session, requested, roots)).toEqual({
        abs: kept,
        rel: kept
      });
    }
  });

  it("reads, validates and lists it by the old ref", async () => {
    const { session, kept, library, roots } = setup();
    const read = JSON.parse(
      await handleReadArtifact(session, { path: "artifacts/dash/dash.html" }, roots)
    );
    expect(read.success).toBe(true);
    expect(read.path).toBe(kept);
    expect(read.content).toContain("Dash v1");
    const checked = JSON.parse(
      await handleValidateArtifact(session, { path: "artifacts/dash/dash.html" }, roots)
    );
    expect(checked.path).toBe(kept);
    const all = JSON.parse(await handleListArtifacts(session, {}, roots));
    // Once: as a library entry, no longer under artifacts/.
    expect(all.projectLibrary.entries).toEqual([path.join(library, "dash")]);
    expect(all.entries.join("\n")).not.toContain("dash.html");
  });

  it("patches and updates the kept file through the old path and creates nothing under artifacts/", async () => {
    const { session, kept, roots } = setup();
    const patched = JSON.parse(
      await handlePatchArtifact(
        session,
        {
          path: "artifacts/dash/dash.html",
          replacements: [{ old_string: "Dash v1", new_string: "Dash v2" }]
        },
        roots
      )
    );
    expect(patched.success).toBe(true);
    expect(patched.path).toBe(kept);
    expect(fs.readFileSync(kept, "utf8")).toContain("Dash v2");

    const updated = JSON.parse(
      await handleCreateOrUpdateArtifact(
        "update_artifact",
        session,
        { path: "artifacts/dash/dash.html", content: PAGE.replace("Dash v1", "Dash v3") },
        roots
      )
    );
    expect(updated.path).toBe(kept);
    expect(fs.readFileSync(kept, "utf8")).toContain("Dash v3");

    const created = JSON.parse(
      await handleCreateOrUpdateArtifact(
        "create_artifact",
        session,
        { path: "artifacts/dash/dash.html", content: PAGE.replace("Dash v1", "Dash v4") },
        roots
      )
    );
    expect(created.path).toBe(kept);
    expect(fs.readFileSync(kept, "utf8")).toContain("Dash v4");
    expect(fs.existsSync(path.join(session, "artifacts", "dash"))).toBe(false);
  });

  it("sends a workspace write and read of the old relative path to the kept file", () => {
    const { session, kept, library, roots } = setup();
    const ctx = {
      workspaceRoot: session,
      deliverableScope: chatDeliverableScope("sess-a"),
      ...roots
    };
    for (const profile of ["author", "edit"] as const) {
      const target = resolveValidatedWriteTarget("artifacts/dash/dash.html", ctx, profile);
      expect(target.absPath).toBe(kept);
      expect(target.path).toBe(kept);
      expect(target.redirect?.via).toBe("project-library");
    }
    // A new page in the kept folder lands beside it; a delete is not redirected.
    expect(resolveValidatedWriteTarget("artifacts/dash/b.html", ctx, "author").absPath).toBe(
      path.join(library, "dash", "b.html")
    );
    expect(resolveValidatedWriteTarget("artifacts/dash/dash.html", ctx, "entry").path).toBe(
      "artifacts/dash/dash.html"
    );
    expect(mapReadPath("artifacts/dash/dash.html", null, session)).toBe(kept);
    expect(mapReadPath("artifacts/other/x.html", null, session)).toBe("artifacts/other/x.html");
  });

  it("is a plain artifacts/ write again once the kept file is deleted", async () => {
    const { session, library, roots } = setup();
    fs.rmSync(path.join(library, "dash"), { recursive: true });
    const created = JSON.parse(
      await handleCreateOrUpdateArtifact(
        "create_artifact",
        session,
        { path: "artifacts/dash/dash.html", content: PAGE },
        roots
      )
    );
    expect(created.path).toBe("artifacts/dash/dash.html");
    expect(fs.existsSync(path.join(session, "artifacts", "dash", "dash.html"))).toBe(true);
  });

  it("lets another chat of the project read and edit it by the library path", async () => {
    const { project, kept, library, roots } = setup();
    const other = path.join(project, "chats", "sess-b");
    fs.mkdirSync(other, { recursive: true });
    const patched = JSON.parse(
      await handlePatchArtifact(
        other,
        {
          path: "library/dash/dash.html",
          replacements: [{ old_string: "Dash v1", new_string: "From b" }]
        },
        roots
      )
    );
    expect(patched.success).toBe(true);
    expect(fs.readFileSync(kept, "utf8")).toContain("From b");
    expect(library).toBeTruthy();
  });
});
