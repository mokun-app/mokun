import { normalizeSemanticToolArguments } from "../../../agent/airlock/semantic-normalizer.js";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { buildWorkspaceGrants } from "../../sandbox-roots.js";
import { APPEND_FROM_MAX_BYTES } from "../../workspace-write/write-source.js";
import { handleWorkspaceWriteTool } from "./workspace-write-tool-handlers.js";
import { makeTempDir } from "@mokun/core/test-support";

async function workspaceWith(content: string): Promise<string> {
  const root = await makeTempDir("mokun-write-handler-");
  await writeFile(path.join(root, "app.ts"), content, "utf8");
  return root;
}

describe("workspace_replace batch edits", () => {
  it("applies an edits array in one call", async () => {
    const root = await workspaceWith("const a = 1;\nconst b = 2;\n");

    const raw = await handleWorkspaceWriteTool(
      "workspace_replace",
      {
        path: "app.ts",
        edits: [
          { old_string: "const a = 1;", new_string: "const a = 10;" },
          { old_string: "const b = 2;", new_string: "const b = 20;" }
        ]
      },
      { workspaceRoot: root }
    );

    expect(JSON.parse(raw!)).toMatchObject({
      success: true,
      edits_applied: 2,
      edits_requested: 2,
      additions: expect.any(Number),
      deletions: expect.any(Number)
    });
    expect(JSON.parse(raw!).diff).toBeUndefined();
    await expect(readFile(path.join(root, "app.ts"), "utf8")).resolves.toBe(
      "const a = 10;\nconst b = 20;\n"
    );
  });

  it("leaves the file unchanged and reports matched indices when a later edit misses", async () => {
    const root = await workspaceWith("const a = 1;\nconst b = 2;\n");
    let diagnostic: any;
    try {
      await handleWorkspaceWriteTool(
        "workspace_replace",
        {
          path: "app.ts",
          edits: [
            { old_string: "const a = 1;", new_string: "const a = 10;" },
            { old_string: "missing", new_string: "nope" }
          ]
        },
        { workspaceRoot: root }
      );
    } catch (error) {
      diagnostic = JSON.parse((error as Error).message);
    }
    expect(diagnostic).toMatchObject({
      kind: "diagnostic",
      evidence: {
        committed: false,
        matched_indices: [0],
        edits_applied: 0,
        failed_index: 1
      }
    });
    await expect(readFile(path.join(root, "app.ts"), "utf8")).resolves.toBe(
      "const a = 1;\nconst b = 2;\n"
    );
  });

  it("accepts a JSON-stringified edits array (local models do this)", async () => {
    const root = await workspaceWith("value = OLD;\n");

    const raw = await handleWorkspaceWriteTool(
      "workspace_replace",
      {
        path: "app.ts",
        edits: JSON.stringify([{ old_string: "OLD", new_string: "NEW" }])
      },
      { workspaceRoot: root }
    );

    expect(JSON.parse(raw!)).toMatchObject({ success: true, edits_applied: 1 });
    await expect(readFile(path.join(root, "app.ts"), "utf8")).resolves.toBe("value = NEW;\n");
  });

  it("still supports the single old_string/new_string form", async () => {
    const root = await workspaceWith("value = OLD;\n");

    const raw = await handleWorkspaceWriteTool(
      "workspace_replace",
      { path: "app.ts", old_string: "OLD", new_string: "NEW" },
      { workspaceRoot: root }
    );

    expect(JSON.parse(raw!)).toMatchObject({ success: true });
    await expect(readFile(path.join(root, "app.ts"), "utf8")).resolves.toBe("value = NEW;\n");
  });

  it("reads a patch slot spelled None as no patch and edits with the other fields", async () => {
    const root = await workspaceWith("value = OLD;\n");

    const raw = await handleWorkspaceWriteTool(
      "workspace_replace",
      { path: "app.ts", old_string: "OLD", new_string: "NEW", replace_all: false, patch: "None" },
      { workspaceRoot: root }
    );

    expect(JSON.parse(raw!)).toMatchObject({ success: true });
    await expect(readFile(path.join(root, "app.ts"), "utf8")).resolves.toBe("value = NEW;\n");
  });

  it("ignores empty edits[] when top-level old_string/new_string is valid", async () => {
    const root = await workspaceWith("value = OLD;\n");

    const raw = await handleWorkspaceWriteTool(
      "workspace_replace",
      {
        path: "app.ts",
        old_string: "OLD",
        new_string: "NEW",
        replace_all: false,
        edits: []
      },
      { workspaceRoot: root }
    );

    expect(JSON.parse(raw!)).toMatchObject({ success: true, edits_applied: 1 });
    await expect(readFile(path.join(root, "app.ts"), "utf8")).resolves.toBe("value = NEW;\n");
  });

  it("applies camelCase oldText/newText aliases once the airlock named them", async () => {
    const root = await workspaceWith("value = OLD;\n");

    const raw = await handleWorkspaceWriteTool(
      "workspace_replace",
      normalizeSemanticToolArguments("workspace_replace", {
        path: "app.ts",
        edits: [{ oldText: "OLD", newText: "NEW" }]
      }).value,
      { workspaceRoot: root }
    );

    expect(JSON.parse(raw!)).toMatchObject({ success: true, edits_applied: 1 });
    await expect(readFile(path.join(root, "app.ts"), "utf8")).resolves.toBe("value = NEW;\n");
  });

  it("accepts a single edit object without wrapping array", async () => {
    const root = await workspaceWith("value = OLD;\n");

    const raw = await handleWorkspaceWriteTool(
      "workspace_replace",
      {
        path: "app.ts",
        edits: { old_string: "OLD", new_string: "NEW" }
      },
      { workspaceRoot: root }
    );

    expect(JSON.parse(raw!)).toMatchObject({ success: true, edits_applied: 1 });
    await expect(readFile(path.join(root, "app.ts"), "utf8")).resolves.toBe("value = NEW;\n");
  });

  it("reports malformed edits distinctly from missing args", async () => {
    const root = await workspaceWith("noop\n");
    const raw = await handleWorkspaceWriteTool(
      "workspace_replace",
      { path: "app.ts", edits: [{ nope: true }] },
      { workspaceRoot: root }
    );
    const parsed = JSON.parse(raw!);
    expect(parsed.success).toBe(false);
    expect(parsed.error).toContain("edits was provided");
  });

  it("names both accepted shapes when neither is supplied", async () => {
    const root = await workspaceWith("noop\n");

    const raw = await handleWorkspaceWriteTool(
      "workspace_replace",
      { path: "app.ts" },
      { workspaceRoot: root }
    );

    const parsed = JSON.parse(raw!);
    expect(parsed.success).toBe(false);
    expect(parsed.error).toContain("old_string");
    expect(parsed.error).toContain("edits[]");
  });

  it("applies per-edit paths across multiple files in one call", async () => {
    const root = await makeTempDir("mokun-write-multi-");
    await writeFile(path.join(root, "a.ts"), "export const a = 1;\n", "utf8");
    await writeFile(path.join(root, "b.ts"), "export const b = 2;\n", "utf8");

    const raw = await handleWorkspaceWriteTool(
      "workspace_replace",
      {
        edits: [
          { path: "a.ts", old_string: "a = 1", new_string: "a = 10" },
          { path: "b.ts", old_string: "b = 2", new_string: "b = 20" }
        ]
      },
      { workspaceRoot: root }
    );

    const parsed = JSON.parse(raw!);
    expect(parsed.success).toBe(true);
    expect(parsed.files).toHaveLength(2);
    expect(parsed.edits_applied).toBe(2);
    await expect(readFile(path.join(root, "a.ts"), "utf8")).resolves.toContain("a = 10");
    await expect(readFile(path.join(root, "b.ts"), "utf8")).resolves.toContain("b = 20");
  });

  it("rolls back all files when one edit in a multi-file batch misses", async () => {
    const root = await makeTempDir("mokun-write-multi-fail-");
    await writeFile(path.join(root, "a.ts"), "export const a = 1;\n", "utf8");
    await writeFile(path.join(root, "b.ts"), "export const b = 2;\n", "utf8");

    await expect(
      handleWorkspaceWriteTool(
        "workspace_replace",
        {
          edits: [
            { path: "a.ts", old_string: "a = 1", new_string: "a = 99" },
            { path: "b.ts", old_string: "missing", new_string: "b = 99" }
          ]
        },
        { workspaceRoot: root }
      )
    ).rejects.toThrow(/old_string not found/);

    await expect(readFile(path.join(root, "a.ts"), "utf8")).resolves.toContain("a = 1");
    await expect(readFile(path.join(root, "b.ts"), "utf8")).resolves.toContain("b = 2");
  });
});

describe("removed legacy write tools", () => {
  it("no longer dispatches workspace_write or workspace_edit", async () => {
    const root = await workspaceWith("x\n");

    await expect(
      handleWorkspaceWriteTool(
        "workspace_write",
        { path: "app.ts", content: "y" },
        {
          workspaceRoot: root
        }
      )
    ).resolves.toBeNull();
    await expect(
      handleWorkspaceWriteTool(
        "workspace_edit",
        { path: "app.ts", hunks: [] },
        {
          workspaceRoot: root
        }
      )
    ).resolves.toBeNull();
  });
});

describe("chat deliverable path redirect", () => {
  it("remaps off-scope creates into artifacts/ of the chat session root", async () => {
    const sessionId = "sess-redirect-1";
    const root = path.join(await makeTempDir("mokun-chat-write-redirect-"), "chats", sessionId);

    const raw = await handleWorkspaceWriteTool(
      "workspace_create",
      {
        path: "mokun-chat/index.html",
        content: "<!DOCTYPE html><html><body>hi</body></html>"
      },
      {
        workspaceRoot: root,
        deliverableScope: { sessionId }
      }
    );

    const parsed = JSON.parse(raw!);
    expect(parsed.success).toBe(true);
    expect(parsed.path).toBe("artifacts/mokun-chat/index.html");
    expect(parsed.path_redirected).toEqual({
      from: "mokun-chat/index.html",
      to: "artifacts/mokun-chat/index.html",
      via: "artifacts"
    });
    expect(parsed.chat_deliverable_redirect).toBeUndefined();
    await expect(
      readFile(path.join(root, "artifacts", "mokun-chat", "index.html"), "utf8")
    ).resolves.toContain("hi");
    await expect(readFile(path.join(root, "mokun-chat", "index.html"), "utf8")).rejects.toThrow();
  });

  it("keeps a code-mode project's index entry under artifacts/ as written", async () => {
    const root = await makeTempDir("mokun-code-artifacts-dir-");

    const raw = await handleWorkspaceWriteTool(
      "workspace_create",
      { path: "artifacts/site/index.html", content: "<!DOCTYPE html><html><body>hi</body></html>" },
      { workspaceRoot: root }
    );

    expect(JSON.parse(raw!).path).toBe("artifacts/site/index.html");
    await expect(
      readFile(path.join(root, "artifacts", "site", "index.html"), "utf8")
    ).resolves.toContain("hi");
  });

  it("keeps editing a legacy index entry that already exists in the chat session root", async () => {
    const sessionId = "sess-legacy-1";
    const root = path.join(await makeTempDir("mokun-chat-legacy-entry-"), "chats", sessionId);
    const legacyDir = path.join(root, "artifacts", "trip");
    await mkdir(legacyDir, { recursive: true });
    await writeFile(path.join(legacyDir, "index.html"), "<h1>Old</h1>", "utf8");

    const raw = await handleWorkspaceWriteTool(
      "workspace_replace",
      { path: "artifacts/trip/index.html", old_string: "Old", new_string: "New" },
      { workspaceRoot: root, deliverableScope: { sessionId } }
    );

    expect(JSON.parse(raw!).success).toBe(true);
    await expect(readFile(path.join(legacyDir, "index.html"), "utf8")).resolves.toBe(
      "<h1>New</h1>"
    );
  });

  it("writes unreserved relative files into the working folder", async () => {
    const root = await makeTempDir("mokun-chat-workspace-");
    const folder = await makeTempDir("mokun-cowork-folder-");

    const raw = await handleWorkspaceWriteTool(
      "workspace_create",
      { path: "notes.md", content: "hello from cowork" },
      {
        workspaceRoot: root,
        deliverableScope: { sessionId: "sess-cowork-1" },
        workingFolder: folder
      }
    );

    const parsed = JSON.parse(raw!);
    expect(parsed.success).toBe(true);
    await expect(readFile(path.join(folder, "notes.md"), "utf8")).resolves.toBe(
      "hello from cowork"
    );
    await expect(readFile(path.join(root, "notes.md"), "utf8")).rejects.toThrow();
    expect(String(parsed.path)).toMatch(/notes\.md$/);
  });
});

describe("project library write grant", () => {
  it("edits a promoted artifact in place by absolute path and reports it absolutely", async () => {
    const project = await makeTempDir("mokun-chat-library-");
    const root = path.join(project, "chats", "sess-lib-1");
    const library = path.join(project, "library");
    await mkdir(path.join(library, "dash"), { recursive: true });
    await writeFile(path.join(library, "dash", "dash.html"), "<h1>Old</h1>", "utf8");

    const raw = await handleWorkspaceWriteTool(
      "workspace_replace",
      { path: path.join(library, "dash", "dash.html"), old_string: "Old", new_string: "New" },
      {
        workspaceRoot: root,
        deliverableScope: { sessionId: "sess-lib-1" },
        grants: buildWorkspaceGrants({ projectLibrary: library })
      }
    );

    expect(JSON.parse(raw!).success).toBe(true);
    await expect(readFile(path.join(library, "dash", "dash.html"), "utf8")).resolves.toBe(
      "<h1>New</h1>"
    );
  });
});

describe("remembered always-allow write grant", () => {
  it("writes into an outside folder the user approved (no sandbox escape)", async () => {
    const project = await makeTempDir("mokun-allowed-write-");
    const root = path.join(project, "chats", "sess-aw-1");
    const notes = path.join(project, "notes");
    await mkdir(notes, { recursive: true });

    const raw = await handleWorkspaceWriteTool(
      "workspace_create",
      { path: path.join(notes, "idea.md"), content: "hello" },
      {
        workspaceRoot: root,
        deliverableScope: { sessionId: "sess-aw-1" },
        grants: buildWorkspaceGrants({ allowedWriteRoots: [notes] })
      }
    );

    expect(JSON.parse(raw!).success).toBe(true);
    await expect(readFile(path.join(notes, "idea.md"), "utf8")).resolves.toBe("hello");
  });

  it("still refuses an outside folder without the grant", async () => {
    const project = await makeTempDir("mokun-allowed-write-");
    const root = path.join(project, "chats", "sess-aw-2");
    const notes = path.join(project, "notes");
    await mkdir(notes, { recursive: true });

    await expect(
      handleWorkspaceWriteTool(
        "workspace_create",
        { path: path.join(notes, "idea.md"), content: "hello" },
        {
          workspaceRoot: root,
          deliverableScope: { sessionId: "sess-aw-2" },
          grants: buildWorkspaceGrants({})
        }
      )
    ).rejects.toThrow(/escapes workspace sandbox/);
  });
});

describe("workspace_append from", () => {
  const SNIPPET =
    '<section data-slide data-component="title-left">\n  <h1>Headline</h1>\n</section>\n';

  async function kit(): Promise<{ root: string; kitDir: string }> {
    const project = await makeTempDir("mokun-append-from-");
    const root = path.join(project, "chats", "sess-from-1");
    const kitDir = path.join(project, "design-system", "components");
    await mkdir(root, { recursive: true });
    await mkdir(kitDir, { recursive: true });
    await writeFile(path.join(kitDir, "title.html"), SNIPPET, "utf8");
    return { root, kitDir };
  }

  const append = (root: string, kitDir: string | null, args: Record<string, unknown>) =>
    handleWorkspaceWriteTool("workspace_append", args, {
      workspaceRoot: root,
      deliverableScope: { sessionId: "sess-from-1" },
      grants: buildWorkspaceGrants({
        workingFolder: root,
        ...(kitDir ? { readOnlyRoots: [path.dirname(kitDir)] } : {})
      })
    });

  it("copies the text of a read-granted file byte for byte onto the end of path", async () => {
    const { root, kitDir } = await kit();
    await writeFile(path.join(root, "deck.html"), "<div data-deck>\n", "utf8");

    const raw = await append(root, kitDir, {
      path: "deck.html",
      from: path.join(kitDir, "title.html")
    });

    expect(JSON.parse(raw!)).toMatchObject({
      success: true,
      copied_from: path.join(kitDir, "title.html")
    });
    await expect(readFile(path.join(root, "deck.html"), "utf8")).resolves.toBe(
      `<div data-deck>\n${SNIPPET}`
    );
  });

  it("refuses content and from together, and names the fix", async () => {
    const { root, kitDir } = await kit();
    const raw = await append(root, kitDir, {
      path: "deck.html",
      content: "x",
      from: path.join(kitDir, "title.html")
    });
    expect(JSON.parse(raw!)).toEqual({
      success: false,
      error: expect.stringContaining("either content or from, not both")
    });
    await expect(readFile(path.join(root, "deck.html"), "utf8")).rejects.toThrow();
  });

  it("refuses a call with neither content nor from", async () => {
    const { root } = await kit();
    const raw = await append(root, null, { path: "deck.html" });
    expect(JSON.parse(raw!)).toEqual({
      success: false,
      error: expect.stringContaining("needs content or from")
    });
  });

  it("ignores an empty content next to from (a grammar-forced empty value)", async () => {
    const { root, kitDir } = await kit();
    const raw = await append(root, kitDir, {
      path: "deck.html",
      content: "",
      from: path.join(kitDir, "title.html")
    });
    expect(JSON.parse(raw!).success).toBe(true);
    await expect(readFile(path.join(root, "deck.html"), "utf8")).resolves.toBe(SNIPPET);
  });

  it("refuses a source outside every grant and writes nothing", async () => {
    const { root, kitDir } = await kit();
    const outside = path.join(path.dirname(path.dirname(kitDir)), "private", "secret.txt");
    await mkdir(path.dirname(outside), { recursive: true });
    await writeFile(outside, "private", "utf8");

    const raw = await append(root, kitDir, { path: "deck.html", from: outside });

    expect(JSON.parse(raw!)).toEqual({
      success: false,
      error: expect.stringContaining("cannot read from")
    });
    await expect(readFile(path.join(root, "deck.html"), "utf8")).rejects.toThrow();
  });

  it("refuses a binary source, a folder and a missing file with a reason", async () => {
    const { root, kitDir } = await kit();
    await writeFile(
      path.join(kitDir, "logo.png"),
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 1])
    );
    const binary = JSON.parse(
      (await append(root, kitDir, { path: "d.html", from: path.join(kitDir, "logo.png") }))!
    );
    expect(binary.error).toContain("binary file");
    const folder = JSON.parse((await append(root, kitDir, { path: "d.html", from: kitDir }))!);
    expect(folder.error).toContain("is a directory");
    const missing = JSON.parse(
      (await append(root, kitDir, { path: "d.html", from: path.join(kitDir, "none.html") }))!
    );
    expect(missing.success).toBe(false);
    await expect(readFile(path.join(root, "d.html"), "utf8")).rejects.toThrow();
  });

  it("refuses a source above the size cap and says the limit", async () => {
    const { root, kitDir } = await kit();
    await writeFile(path.join(kitDir, "big.html"), "a".repeat(APPEND_FROM_MAX_BYTES + 1), "utf8");
    const raw = await append(root, kitDir, { path: "d.html", from: path.join(kitDir, "big.html") });
    expect(JSON.parse(raw!).error).toContain(`at most ${APPEND_FROM_MAX_BYTES / 1024} KB`);
  });

  describe("slots", () => {
    const SLOTTED =
      '<section data-component="title-left">\n  <h1 data-slot="t1">Headline</h1>\n  <p data-slot="t2">Body</p>\n</section>\n';

    async function slottedKit(): Promise<{ root: string; kitDir: string; from: string }> {
      const { root, kitDir } = await kit();
      const from = path.join(kitDir, "slotted.html");
      await writeFile(from, SLOTTED, "utf8");
      return { root, kitDir, from };
    }

    it("appends the copy with its slots filled, so a component taken twice never collides", async () => {
      const { root, kitDir, from } = await slottedKit();
      const slide = (t1: string) =>
        append(root, kitDir, { path: "deck.html", from, slots: { t1 } });

      const first = JSON.parse((await slide("Opening"))!);
      await slide("Closing");

      expect(first).toMatchObject({ success: true, copied_from: from, filled_slots: ["t1"] });
      await expect(readFile(path.join(root, "deck.html"), "utf8")).resolves.toBe(
        SLOTTED.replace(">Headline<", ">Opening<") + SLOTTED.replace(">Headline<", ">Closing<")
      );
    });

    it("takes slots as a JSON string and writes a number as its text", async () => {
      const { root, kitDir, from } = await slottedKit();
      await append(root, kitDir, { path: "deck.html", from, slots: '{"t2": "6"}' });
      await append(root, kitDir, { path: "deck.html", from, slots: { t2: 7 } });
      const written = await readFile(path.join(root, "deck.html"), "utf8");
      expect(written).toContain('data-slot="t2">6</p>');
      expect(written).toContain('data-slot="t2">7</p>');
    });

    it("writes nothing and lists the slot ids when a slot is unknown", async () => {
      const { root, kitDir, from } = await slottedKit();
      const result = JSON.parse(
        (await append(root, kitDir, { path: "deck.html", from, slots: { t7: "x" } }))!
      );
      expect(result.success).toBe(false);
      expect(result.error).toContain("t1, t2");
      await expect(readFile(path.join(root, "deck.html"), "utf8")).rejects.toThrow();
    });

    it("refuses slots without from, and slots that are not an object of text", async () => {
      const { root, kitDir } = await slottedKit();
      const withoutFrom = JSON.parse(
        (await append(root, kitDir, { path: "deck.html", content: "x", slots: { t1: "a" } }))!
      );
      expect(withoutFrom.error).toContain("Pass from");
      for (const slots of ["plain words", ["t1"], { t1: { deep: 1 } }]) {
        const refused = JSON.parse(
          (await append(root, kitDir, {
            path: "deck.html",
            from: path.join(kitDir, "slotted.html"),
            slots
          }))!
        );
        expect(refused.success).toBe(false);
      }
    });

    it("ignores empty slots next to from (a grammar-forced empty value)", async () => {
      const { root, kitDir, from } = await slottedKit();
      for (const [index, slots] of [{}, "", "{}"].entries()) {
        const raw = await append(root, kitDir, { path: `deck-${index}.html`, from, slots });
        expect(JSON.parse(raw!)).toMatchObject({ success: true });
      }
    });
  });

  it("keeps the ordinary write rules of the destination", async () => {
    const { root, kitDir } = await kit();
    await expect(
      append(root, kitDir, { path: "../escape.html", from: path.join(kitDir, "title.html") })
    ).rejects.toThrow(/escapes workspace sandbox/);
    await expect(
      append(root, kitDir, {
        path: path.join(kitDir, "title.html"),
        from: path.join(kitDir, "title.html")
      })
    ).rejects.toThrow();
  });
});

describe("workspace_replace patch versus classic arguments", () => {
  const patchText = [
    "*** Begin Patch",
    "*** Update File: app.ts",
    "@@",
    "-const a = 1;",
    "+const a = 5;",
    "*** End Patch"
  ].join("\n");

  it("treats an empty patch as absent next to path/old_string/new_string", async () => {
    const root = await workspaceWith("const a = 1;\n");

    const raw = await handleWorkspaceWriteTool(
      "workspace_replace",
      {
        new_string: "const a = 2;",
        replace_all: false,
        path: "app.ts",
        old_string: "const a = 1;",
        patch: ""
      },
      { workspaceRoot: root }
    );

    expect(JSON.parse(raw!)).toMatchObject({ success: true });
    await expect(readFile(path.join(root, "app.ts"), "utf8")).resolves.toBe("const a = 2;\n");
  });

  it("applies a real patch that arrives beside empty classic fillers", async () => {
    const root = await workspaceWith("const a = 1;\n");

    const raw = await handleWorkspaceWriteTool(
      "workspace_replace",
      { patch: patchText, replace_all: false, edits: [], path: "", new_string: "" },
      { workspaceRoot: root }
    );

    expect(JSON.parse(raw!)).toMatchObject({ success: true });
    await expect(readFile(path.join(root, "app.ts"), "utf8")).resolves.toBe("const a = 5;\n");
  });

  it("still refuses a patch mixed with a real classic replacement", async () => {
    const root = await workspaceWith("const a = 1;\n");

    const raw = await handleWorkspaceWriteTool(
      "workspace_replace",
      { patch: patchText, path: "app.ts", old_string: "const a = 1;", new_string: "const a = 9;" },
      { workspaceRoot: root }
    );

    expect(JSON.parse(raw!)).toMatchObject({
      success: false,
      error: expect.stringContaining("carries either `patch` or")
    });
    await expect(readFile(path.join(root, "app.ts"), "utf8")).resolves.toBe("const a = 1;\n");
  });
});

describe("workspace_create result", () => {
  it("reports what was stored, not an echo of what was sent", async () => {
    const root = await makeTempDir("mokun-create-result-");
    const content = Array.from({ length: 120 }, (_, i) => `const line${i} = ${i};`).join("\n");

    const raw = await handleWorkspaceWriteTool(
      "workspace_create",
      { path: "big.ts", content },
      { workspaceRoot: root }
    );

    const result = JSON.parse(raw!);
    expect(result).toEqual({
      success: true,
      path: "big.ts",
      bytes: Buffer.byteLength(content),
      total_lines: 120
    });
    await expect(readFile(path.join(root, "big.ts"), "utf8")).resolves.toBe(content);
  });

  it("counts the lines of a file that ends with a newline as a reader would", async () => {
    const root = await makeTempDir("mokun-create-lines-");
    const raw = await handleWorkspaceWriteTool(
      "workspace_create",
      { path: "colors.txt", content: "red\ngreen\nblue\n" },
      { workspaceRoot: root }
    );
    expect(JSON.parse(raw!)).toMatchObject({ total_lines: 3 });
  });

  it("keeps a one-line JSON object as sent and answers a no-op replace with NO CHANGE", async () => {
    const root = await makeTempDir("mokun-create-json-");
    const created = await handleWorkspaceWriteTool(
      "workspace_create",
      { path: "cfg.json", content: '{"port": 8080}' },
      { workspaceRoot: root }
    );
    expect(JSON.parse(created!).stored_differs).toBeUndefined();
    await expect(readFile(path.join(root, "cfg.json"), "utf8")).resolves.toBe('{"port": 8080}');

    const replaced = await handleWorkspaceWriteTool(
      "workspace_replace",
      { path: "cfg.json", old_string: '{"port": 8080}', new_string: '{"port": 8080}' },
      { workspaceRoot: root }
    );
    expect(JSON.parse(replaced!)).toMatchObject({ unchanged: true, edits_applied: 0 });
  });
});

describe("workspace_replace conflicting shapes", () => {
  it("names the keys that collided with the patch", async () => {
    const root = await makeTempDir("mokun-replace-conflict-");
    const raw = await handleWorkspaceWriteTool(
      "workspace_replace",
      {
        patch: "*** Begin Patch\n*** Update File: notes.txt\n@@\n-a\n+b\n*** End Patch",
        edits: [{ old_string: "a", new_string: "b" }]
      },
      { workspaceRoot: root }
    );
    const result = JSON.parse(raw!);
    expect(result.error).toContain("`patch` together with `edits`");
    expect(result.error).toContain("`path`, `edits`, `old_string` or `new_string`");
  });

  it("answers edits without any path with the missing file, not a patch conflict", async () => {
    const root = await makeTempDir("mokun-replace-nopath-");
    const raw = await handleWorkspaceWriteTool(
      "workspace_replace",
      { edits: [{ old_string: "a", new_string: "b" }], patch: "" },
      { workspaceRoot: root }
    );
    expect(JSON.parse(raw!).error).toContain("names no file");
  });

  it.each(["***", "*** Begin Patch", "*** Begin Patch\n*** End Patch"])(
    "reads a patch stub %j beside edits as no patch and asks for the missing path",
    async (stub) => {
      const root = await makeTempDir("mokun-replace-stub-");
      const raw = await handleWorkspaceWriteTool(
        "workspace_replace",
        { edits: [{ old_string: "a", new_string: "b" }], patch: stub },
        { workspaceRoot: root }
      );
      const error = JSON.parse(raw!).error as string;
      expect(error).toContain("names no file");
      expect(error).not.toContain("together with");
    }
  );
});

describe("workspace_replace with an unreadable entry among good ones", () => {
  it("writes nothing and names the entry", async () => {
    const root = await workspaceWith("const a = 1;\nconst b = 2;\n");

    const raw = await handleWorkspaceWriteTool(
      "workspace_replace",
      {
        path: "app.ts",
        edits: [
          { old_string: "const a = 1;", new_string: "const a = 10;" },
          { old_string: "", new_string: "const c = 3;" }
        ]
      },
      { workspaceRoot: root }
    );

    const out = JSON.parse(raw!);
    expect(out).toMatchObject({ success: false, edits_requested: 2, edits_applied: 0 });
    expect(out.error).toContain("edits[1]");
    expect(await readFile(path.join(root, "app.ts"), "utf8")).toBe("const a = 1;\nconst b = 2;\n");
  });

  it("ignores an empty placeholder entry", async () => {
    const root = await workspaceWith("const a = 1;\n");

    const raw = await handleWorkspaceWriteTool(
      "workspace_replace",
      {
        path: "app.ts",
        edits: [{ old_string: "const a = 1;", new_string: "const a = 10;" }, {}]
      },
      { workspaceRoot: root }
    );

    expect(JSON.parse(raw!)).toMatchObject({ success: true, edits_applied: 1 });
  });
});
