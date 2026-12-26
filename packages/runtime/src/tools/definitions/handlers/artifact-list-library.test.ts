import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { handleListArtifacts } from "./artifact-read-handlers.js";
import { buildWorkspaceGrants } from "../../sandbox-roots.js";

describe("handleListArtifacts", () => {
  it("lists the project library beside this chat's artifacts when no path is given", async () => {
    const project = makeTempDirSync("list-library-");
    const session = path.join(project, "chats", "sess-a");
    const library = path.join(project, "library");
    mkdirSync(path.join(session, "artifacts", "mine"), { recursive: true });
    mkdirSync(path.join(library, "board"), { recursive: true });
    mkdirSync(path.join(library, ".hidden"), { recursive: true });
    writeFileSync(path.join(library, "board", "board.html"), "<html></html>");
    const grants = buildWorkspaceGrants({ projectLibrary: library });

    const all = JSON.parse(await handleListArtifacts(session, {}, { grants }));
    expect(all.projectLibrary).toEqual({ path: library, entries: [path.join(library, "board")] });
    expect(all.entries).toContain("dir  artifacts/mine");

    const scoped = JSON.parse(
      await handleListArtifacts(session, { path: "artifacts" }, { grants })
    );
    expect(scoped.projectLibrary).toBeUndefined();

    const inside = JSON.parse(
      await handleListArtifacts(session, { path: "library/board" }, { grants })
    );
    expect(inside.success).toBe(true);
    expect(inside.entries.join("\n")).toContain("board.html");
  });
});
