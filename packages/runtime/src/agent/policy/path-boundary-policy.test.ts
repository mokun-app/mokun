import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  evaluatePathBoundary,
  evaluateWriteCallBoundary,
  findConsentBearingWrite,
  leavesWorkspace,
  evaluateReadBoundary,
  externalReadPaths
} from "./path-boundary-policy.js";
import { consentBearingTarget } from "./path-boundary-consent.js";
import {
  isHarnessOwnedPath,
  HARNESS_OWNED_DIRECTORIES
} from "../../workspace/harness-owned-paths.js";
import { makeTempDirSync } from "@mokun/core/test-support";
import { GIT_CONTROL_ENTRIES } from "../../sandbox/git-protected-paths.js";

describe("harness-owned directories are off limits for writes", () => {
  it("denies writes into every harness-owned directory", () => {
    for (const dir of HARNESS_OWNED_DIRECTORIES) {
      const verdict = evaluatePathBoundary({
        path: `${dir}/index/graph.json`,
        toolName: "workspace_replace"
      });
      expect(verdict.decision, dir).toBe("deny");
      expect(verdict.subject).toBe(dir);
    }
  });

  it("does not deny a project path that merely mentions the name", () => {
    expect(isHarnessOwnedPath("src/codegraph-client.ts")).toBe(false);
    expect(isHarnessOwnedPath("docs/.codegraph-notes.md")).toBe(false);
    expect(
      evaluatePathBoundary({ path: "src/codegraph.ts", toolName: "workspace_create" }).decision
    ).toBe("allow");
  });

  it("sees through dot segments and case when classifying harness-owned paths", () => {
    expect(isHarnessOwnedPath("src/../.codegraph/index.db")).toBe(true);
    expect(isHarnessOwnedPath(".MOKUN/x")).toBe(true);
    expect(isHarnessOwnedPath("src/../lib/a.ts")).toBe(false);
    const traversal = evaluatePathBoundary({
      path: ".mokun/tmp/../state.json",
      toolName: "workspace_create"
    });
    expect(traversal.decision).toBe("deny");
    expect(
      evaluatePathBoundary({
        path: "src/../.codegraph/index.db",
        toolName: "workspace_create",
        workspaceRoot: "/work/project"
      }).decision
    ).toBe("deny");
  });

  it("asks before reading a relative path that climbs out of the workspace", () => {
    const verdict = evaluateReadBoundary({
      paths: ["../../Documents"],
      toolName: "run_analysis",
      workspaceRoot: "/work/project"
    });
    expect(verdict.decision).toBe("ask");
    expect(verdict.subject).toBe("/Documents");
  });

  it("allows writes into the sanctioned .mokun/tmp scratch area with a lifetime caveat", () => {
    const file = evaluatePathBoundary({
      path: ".mokun/tmp/build-preview.cjs",
      toolName: "workspace_create"
    });
    expect(file.decision).toBe("allow");
    expect(file.subject).toBe(".mokun/tmp");
    // Typed guidance = steer note: the area stays harness-owned.
    expect(file.message).toBe("");
    expect(file.guidance?.code).toBe("scratch_write");
    expect(file.guidance?.body).toContain("Never delete `.mokun/tmp/` itself");
    expect(file.guidance?.body).toContain("NOT project source");

    // The scratch carve-out does not leak outside .mokun/tmp/.
    const parent = evaluatePathBoundary({
      path: ".mokun/state.json",
      toolName: "workspace_create"
    });
    expect(parent.decision).toBe("deny");

    const sibling = evaluatePathBoundary({
      path: ".codegraph/tmp/probe.json",
      toolName: "workspace_create"
    });
    expect(sibling.decision).toBe("deny");

    const deep = evaluatePathBoundary({
      path: ".mokun/tmp/nested/deep/preview.html",
      toolName: "workspace_create"
    });
    expect(deep.decision).toBe("allow");
    expect(deep.guidance?.code).toBe("scratch_write");
    // Already in a folder of its own: no instruction to make one.
    expect(deep.guidance?.body).not.toContain("folder below it");
    expect(file.guidance?.body).toContain("this chat's own folder below it");
  });

  it("allows durable design mockups under .mokun/mockups without a scratch caveat", () => {
    const page = evaluatePathBoundary({
      path: ".mokun/mockups/demo-app/index.html",
      toolName: "workspace_create"
    });
    expect(page).toMatchObject({ decision: "allow", message: "", subject: ".mokun/mockups" });
    for (const path of [
      ".mokun/mockups",
      ".mokun/mockups/.hidden/page.html",
      ".mokun/Mockups/demo-app/index.html",
      ".mokun/mockup/demo-app/index.html"
    ]) {
      expect(evaluatePathBoundary({ path, toolName: "workspace_create" }).decision).toBe("deny");
    }
    const refused = evaluatePathBoundary({ path: ".mokun/notes.md", toolName: "workspace_create" });
    expect(refused.message).toContain(".mokun/tmp/");
    expect(refused.message).toContain(".mokun/mockups/");
  });

  it("lets a file tool write the project's own slash commands, and nothing beside them", () => {
    const decide = (path: string) =>
      evaluatePathBoundary({ path, toolName: "workspace_create" }).decision;
    expect(decide(".mokun/commands/tally.md")).toBe("allow");
    for (const path of [
      ".mokun/commands",
      ".mokun/commands/tally.sh",
      ".mokun/commands/.hidden.md",
      ".mokun/commands/deep/tally.md",
      ".mokun/commands/../permissions.json"
    ]) {
      expect(decide(path), path).toBe("deny");
    }
    const refused = evaluatePathBoundary({ path: ".mokun/tally.md", toolName: "workspace_create" });
    expect(refused.message).toContain(".mokun/commands/<name>.md");
  });

  it("does not let a link inside the mockups zone reach the rest of .mokun", () => {
    const root = realpathSync(makeTempDirSync("mokun-boundary-mockups-"));
    mkdirSync(path.join(root, ".mokun", "mockups", "demo-app"), { recursive: true });
    mkdirSync(path.join(root, ".mokun", "checkpoints"));
    symlinkSync(
      path.join(root, ".mokun", "checkpoints"),
      path.join(root, ".mokun", "mockups", "demo-app", "ck")
    );
    const verdict = (rel: string) =>
      evaluatePathBoundary({ path: rel, toolName: "workspace_create", workspaceRoot: root })
        .decision;
    expect(verdict(".mokun/mockups/demo-app/ck/manifest.json")).toBe("deny");
    expect(verdict(".mokun/mockups/demo-app/index.html")).toBe("allow");
  });

  it("does not let a linked command file reach the rest of .mokun", () => {
    const root = realpathSync(makeTempDirSync("mokun-boundary-commands-"));
    mkdirSync(path.join(root, ".mokun", "commands"), { recursive: true });
    writeFileSync(path.join(root, ".mokun", "permissions.json"), "{}");
    symlinkSync(
      path.join(root, ".mokun", "permissions.json"),
      path.join(root, ".mokun", "commands", "tally.md")
    );
    expect(
      evaluatePathBoundary({
        path: ".mokun/commands/tally.md",
        toolName: "workspace_create",
        workspaceRoot: root
      }).decision
    ).toBe("deny");
  });

  it("explains the cause and points at the real fix instead of just refusing", () => {
    const { message } = evaluatePathBoundary({
      path: ".codegraph/index.json",
      toolName: "workspace_write"
    });
    // Why it is refused…
    expect(message).toContain("generated");
    expect(message).toContain("lost on the next run");
    // …what actually causes the symptom…
    expect(message).toContain("SCANNING");
    expect(message).toContain("Tailwind");
    // …and where to look the real answer up, rather than guessing.
    expect(message).toContain("Context7");
    expect(message).toContain("instead of guessing");
    // Reading stays allowed — the block must not read as "this folder is gone".
    expect(message).toContain("Reading inside");
  });
});

describe("leaving the workspace asks, it does not deny", () => {
  it("asks for absolute, home and escaping relative paths", () => {
    for (const path of ["/etc/hosts", "~/Downloads/out.txt", "../sibling/app.ts", "a/../../x.ts"]) {
      expect(evaluatePathBoundary({ path, toolName: "workspace_create" }).decision, path).toBe(
        "ask"
      );
    }
  });

  it("allows ordinary project paths, including harmless dot-segments", () => {
    for (const path of ["src/a.ts", "./src/a.ts", "a/../b.ts", "deep/nested/file.ts"]) {
      expect(evaluatePathBoundary({ path, toolName: "workspace_create" }).decision, path).toBe(
        "allow"
      );
    }
  });

  it("classifies escapes syntactically in both separators", () => {
    expect(leavesWorkspace("..\\\\outside\\\\x.ts")).toBe(true);
    expect(leavesWorkspace("C:/Windows/system32")).toBe(true);
    expect(leavesWorkspace("src/x.ts")).toBe(false);
  });

  it("names the path so a permission prompt can quote it", () => {
    const verdict = evaluatePathBoundary({ path: "/etc/hosts", toolName: "workspace_create" });
    expect(verdict.subject).toBe("/etc/hosts");
    expect(verdict.message).toContain("/etc/hosts");
    expect(verdict.message).toContain("confirmation");
  });

  it("allows absolute paths under the known workspace root", () => {
    const root = "/Users/dev/project";
    const verdict = evaluatePathBoundary({
      path: `${root}/prisma/schema.prisma`,
      toolName: "workspace_create",
      workspaceRoot: root
    });
    expect(verdict.decision).toBe("allow");
    expect(verdict.subject).toBe("prisma/schema.prisma");
    expect(leavesWorkspace(`${root}/Plan.MD`, root)).toBe(false);
  });

  it("still asks for absolute paths outside the known workspace root", () => {
    const verdict = evaluatePathBoundary({
      path: "/tmp/elsewhere.txt",
      toolName: "workspace_create",
      workspaceRoot: "/Users/dev/project"
    });
    expect(verdict.decision).toBe("ask");
    expect(verdict.subject).toBe("/tmp/elsewhere.txt");
  });

  it("allows writes under a granted working-folder prefix", () => {
    const folder = "/Users/dev/Inbox";
    const verdict = evaluatePathBoundary({
      path: `${folder}/notes.md`,
      toolName: "workspace_create",
      workspaceRoot: "/Users/dev/project",
      allowedPathPrefixes: [folder]
    });
    expect(verdict.decision).toBe("allow");
    expect(verdict.subject).toBe(`${folder}/notes.md`);
  });
});

describe("consent-bearing configs are an always-ask, never a silent write", () => {
  it("asks for the project hooks config and every spelling or holder of it", () => {
    for (const spelling of [
      ".mokun/hooks.json",
      "./.mokun/hooks.json",
      "src/../.mokun/hooks.json",
      ".MOKUN/HOOKS.JSON",
      ".mokun",
      ".mokun/"
    ]) {
      const verdict = evaluatePathBoundary({ path: spelling, toolName: "workspace_create" });
      expect(verdict.decision, spelling).toBe("ask");
      expect(verdict.alwaysAsk, spelling).toBe(true);
      expect(verdict.subject).toBe(".mokun/hooks.json");
      expect(verdict.refusal?.code).toBe("user_consent_required");
    }
  });

  it("matches absolute and aliased spellings by canonical identity under the root", () => {
    const root = makeTempDirSync("mokun-consent-");
    mkdirSync(path.join(root, ".mokun"));
    writeFileSync(path.join(root, ".mokun", "hooks.json"), "{}");
    const verdict = evaluatePathBoundary({
      path: path.join(realpathSync(root), ".mokun", "hooks.json"),
      toolName: "workspace_replace",
      workspaceRoot: root
    });
    expect(verdict).toMatchObject({ decision: "ask", alwaysAsk: true });
  });

  it("asks for hook scripts and the Claude settings hooks are imported from", () => {
    const root = makeTempDirSync("mokun-consent-scripts-");
    mkdirSync(path.join(root, ".claude"));
    writeFileSync(
      path.join(root, ".claude", "settings.json"),
      JSON.stringify({
        hooks: {
          PreToolUse: [
            {
              matcher: "Bash",
              hooks: [{ type: "command", command: "node tools/guard.js" }]
            }
          ]
        }
      })
    );
    for (const spelling of [
      ".claude/hooks/check.sh",
      ".Claude/Hooks/check.sh",
      ".claude/settings.json",
      ".claude/settings.local.json",
      ".claude/settings.dev.json",
      ".claude",
      ".mokun/hooks/lint.sh",
      "tools/guard.js",
      "./tools/../tools/guard.js",
      path.join(root, "tools", "guard.js")
    ]) {
      expect(
        findConsentBearingWrite({
          toolName: "workspace_create",
          args: { path: spelling },
          workspaceRoot: root
        })?.alwaysAsk,
        spelling
      ).toBe(true);
    }
    for (const spelling of ["tools/other.js", ".claude/agents/x.md", "src/hooks/a.sh"]) {
      expect(
        findConsentBearingWrite({
          toolName: "workspace_create",
          args: { path: spelling },
          workspaceRoot: root
        }),
        spelling
      ).toBeUndefined();
    }
  });

  it("leaves the rest of .mokun a deny", () => {
    expect(
      evaluatePathBoundary({ path: ".mokun/mcp.json", toolName: "workspace_create" }).decision
    ).toBe("deny");
  });

  it("finds the config among any write path of a call, including handler-resolved aliases", () => {
    expect(
      findConsentBearingWrite({
        toolName: "workspace_replace",
        args: {
          path: "src/a.ts",
          edits: [{ path: "src/b.ts" }, { path: ".mokun/hooks.json" }]
        }
      })?.alwaysAsk
    ).toBe(true);
    expect(
      findConsentBearingWrite({
        toolName: "download_file",
        args: JSON.stringify({ url: "https://example.com/h.json", dest: ".mokun/hooks.json" })
      })?.alwaysAsk
    ).toBe(true);
    expect(
      findConsentBearingWrite({ toolName: "workspace_read", args: { path: ".mokun/hooks.json" } })
    ).toBeUndefined();
    expect(
      findConsentBearingWrite({ toolName: "workspace_create", args: { path: "src/hooks.json" } })
    ).toBeUndefined();
  });
});

describe("read boundary (externalReadArguments)", () => {
  it("reads the declared read argument of a tool and nothing for other tools", () => {
    expect(externalReadPaths("run_analysis", JSON.stringify({ read: ["/a", " ", "/b"] }))).toEqual([
      "/a",
      "/b"
    ]);
    expect(externalReadPaths("run_analysis", JSON.stringify({ read: "/a" }))).toEqual(["/a"]);
    expect(externalReadPaths("workspace_read", JSON.stringify({ read: ["/a"] }))).toEqual([]);
  });

  it("asks only for paths outside the workspace and the granted folders", () => {
    const root = "/Users/me/project";
    expect(
      evaluateReadBoundary({
        paths: ["daten", `${root}/x`],
        toolName: "run_analysis",
        workspaceRoot: root
      }).decision
    ).toBe("allow");
    expect(
      evaluateReadBoundary({
        paths: ["/Users/me/Ordner/2025"],
        toolName: "run_analysis",
        workspaceRoot: root,
        allowedPathPrefixes: ["/Users/me/Ordner"]
      }).decision
    ).toBe("allow");
    const one = evaluateReadBoundary({
      paths: ["/Users/me/Downloads"],
      toolName: "run_analysis",
      workspaceRoot: root
    });
    expect(one).toMatchObject({
      decision: "ask",
      rememberPrefix: "/Users/me/Downloads",
      subject: "/Users/me/Downloads"
    });
    expect(one.refusal?.code).toBe("outside_workspace");
    const two = evaluateReadBoundary({
      paths: ["/Users/me/A", "/Users/me/B"],
      toolName: "run_analysis",
      workspaceRoot: root
    });
    expect(two.decision).toBe("ask");
    expect(two.rememberPrefix).toBeUndefined();
    expect(two.message).toContain("/Users/me/B");
  });
});

describe("a call naming several write paths is judged on every path", () => {
  const anchored = (...paths: string[]) =>
    JSON.stringify({
      files: paths.map((path) => ({ path, edits: [{ oldText: "a", newText: "b" }] }))
    });

  it("denies when only the second file is harness-owned", () => {
    const verdict = evaluateWriteCallBoundary({
      toolName: "workspace_edit_anchored",
      args: anchored("src/a.ts", ".codegraph/index.db"),
      workspaceRoot: "/ws"
    });
    expect(verdict?.decision).toBe("deny");
    expect(verdict?.path).toBe(".codegraph/index.db");
  });

  it("asks for the outside file of a patch and names it", () => {
    const patch =
      "*** Begin Patch\n*** Add File: a.ts\n+x\n*** Add File: /elsewhere/b.ts\n+y\n*** End Patch";
    const verdict = evaluateWriteCallBoundary({
      toolName: "workspace_replace",
      args: JSON.stringify({ patch }),
      workspaceRoot: "/ws"
    });
    expect(verdict?.decision).toBe("ask");
    expect(verdict?.path).toBe("/elsewhere/b.ts");
  });

  it("judges the scopes of a rename like write paths", () => {
    const verdict = evaluateWriteCallBoundary({
      toolName: "workspace_rename_symbol",
      args: { existing_symbol: "a", new_symbol: "b", paths: ["src", ".codegraph"] },
      workspaceRoot: "/ws"
    });
    expect(verdict?.decision).toBe("deny");
    expect(verdict?.path).toBe(".codegraph");
  });

  it("lets deny outrank a consent-bearing ask and ignores calls that do not write", () => {
    const verdict = evaluateWriteCallBoundary({
      toolName: "workspace_edit_anchored",
      args: anchored(".mokun/hooks.json", ".mokun/checkpoints/x"),
      workspaceRoot: "/ws"
    });
    expect(verdict?.decision).toBe("deny");
    expect(
      evaluateWriteCallBoundary({ toolName: "workspace_read", args: { path: ".mokun/x" } })
    ).toBeUndefined();
  });

  it("allows an all-inside batch and lets a stored rule skip folders but not consent", () => {
    const inside = evaluateWriteCallBoundary({
      toolName: "workspace_edit_anchored",
      args: anchored("src/a.ts", "src/b.ts"),
      workspaceRoot: "/ws"
    });
    expect(inside?.decision).toBe("allow");
    expect(
      evaluateWriteCallBoundary({
        toolName: "workspace_edit_anchored",
        args: anchored("src/a.ts", ".codegraph/x"),
        workspaceRoot: "/ws",
        storedRuleCoversPaths: true
      })
    ).toBeUndefined();
  });
});

describe("harness-owned directories are recognised through symlinks", () => {
  it("denies a write whose directory is a link into .mokun or .codegraph", () => {
    const root = realpathSync(makeTempDirSync("mokun-boundary-link-"));
    mkdirSync(path.join(root, ".mokun", "checkpoints"), { recursive: true });
    mkdirSync(path.join(root, ".codegraph"));
    symlinkSync(path.join(root, ".mokun"), path.join(root, "cache"));
    symlinkSync(".codegraph", path.join(root, "index"));
    for (const target of ["cache/checkpoints/manifest.json", "index/graph.db"]) {
      const verdict = evaluatePathBoundary({
        path: target,
        toolName: "workspace_create",
        workspaceRoot: root
      });
      expect(verdict.decision, target).toBe("deny");
    }
    expect(
      evaluatePathBoundary({ path: "src/a.ts", toolName: "workspace_create", workspaceRoot: root })
        .decision
    ).toBe("allow");
  });

  it("does not let a link inside the scratch area reach the rest of .mokun", () => {
    const root = realpathSync(makeTempDirSync("mokun-boundary-scratch-"));
    mkdirSync(path.join(root, ".mokun", "tmp"), { recursive: true });
    mkdirSync(path.join(root, ".mokun", "checkpoints"));
    symlinkSync(path.join(root, ".mokun", "checkpoints"), path.join(root, ".mokun", "tmp", "ck"));
    expect(
      evaluatePathBoundary({
        path: ".mokun/tmp/ck/manifest.json",
        toolName: "workspace_create",
        workspaceRoot: root
      }).decision
    ).toBe("deny");
    expect(
      evaluatePathBoundary({
        path: ".mokun/tmp/out.txt",
        toolName: "workspace_create",
        workspaceRoot: root
      }).decision
    ).toBe("allow");
  });
});

describe("credential files inside the workspace", () => {
  function project(): string {
    const root = realpathSync(makeTempDirSync("mokun-boundary-cred-"));
    mkdirSync(path.join(root, "venv-like", "bin"), { recursive: true });
    mkdirSync(path.join(root, ".env.d"));
    for (const file of [".env", ".env.example", "certs/server.pem", "src/app.ts"]) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      writeFileSync(path.join(root, file), "TOKEN=demo\n");
    }
    return root;
  }
  const read = (root: string, paths: string[], allowed: string[] = []) =>
    evaluateReadBoundary({
      paths,
      toolName: "workspace_read",
      workspaceRoot: root,
      allowedPathPrefixes: allowed
    });

  it("asks per call, never remembered, with a refusal for callers that cannot ask", () => {
    const root = project();
    const verdict = read(root, [".env"]);
    expect(verdict.decision).toBe("ask");
    expect(verdict.alwaysAsk).toBe(true);
    expect(verdict.rememberPrefix).toBeUndefined();
    expect(verdict.refusal?.code).toBe("credential_file");
    expect(read(root, ["certs/server.pem"]).decision).toBe("ask");
    expect(read(root, [path.join(root, ".env")]).decision).toBe("ask");
  });

  it("lets templates, ordinary files, directories and missing files through", () => {
    const root = project();
    for (const target of [".env.example", "src/app.ts", ".env.d", ".env.missing"]) {
      expect(read(root, [target]).decision, target).toBe("allow");
    }
  });

  it("asks for a credential file read through a link with an ordinary name", () => {
    const root = project();
    symlinkSync(path.join(root, ".env"), path.join(root, "notes.txt"));
    symlinkSync(path.join(root, "missing-target"), path.join(root, "dangling.txt"));
    expect(read(root, ["notes.txt"]).decision).toBe("ask");
    expect(read(root, ["dangling.txt"]).decision).toBe("allow");
  });

  it("honors a grant of the file itself, not one that covers the whole workspace", () => {
    const root = project();
    expect(read(root, [".env"], [path.join(root, ".env")]).decision).toBe("allow");
    expect(read(root, [".env"], [root]).decision).toBe("ask");
    expect(read(root, [".env"], [path.dirname(root)]).decision).toBe("ask");
  });

  it("refuses a call that mixes a credential file with a path outside the project", () => {
    const root = project();
    expect(read(root, [".env", "/etc/hosts"]).decision).toBe("deny");
  });

  it("reaches every read tool that names a path, search scope included", () => {
    const root = project();
    for (const toolName of ["workspace_read", "workspace_search", "workspace_ls"]) {
      const verdict = evaluateReadBoundary({
        paths: externalReadPaths(toolName, JSON.stringify({ path: ".env" })),
        toolName,
        workspaceRoot: root
      });
      expect(verdict.decision, toolName).toBe("ask");
    }
  });
});

describe("every writer's destination argument gets a write verdict", () => {
  const WRITERS: Array<[string, Record<string, unknown>, string]> = [
    ["create_artifact", { path: "$DEST", content: "x" }, "path"],
    ["update_artifact", { path: "$DEST" }, "path"],
    ["create_document", { path: "$DEST" }, "path"],
    ["create_spreadsheet", { file: "$DEST" }, "file alias"],
    ["create_presentation", { outputPath: "$DEST" }, "outputPath alias"],
    ["edit_document", { file: "$DEST" }, "file alias"],
    ["download_file", { url: "https://example.test/a", dest: "$DEST" }, "dest alias"],
    ["web_collect", { url: "https://example.test/a", path: "$DEST" }, "path"],
    [
      "web_fetch",
      { url: "https://example.test/a", mode: "collect", path: "$DEST" },
      "collect path"
    ],
    ["web_monitor", { url: "https://example.test/a", path: "$DEST" }, "path"],
    ["run_analysis", { code: "result = 1", output_file: "$DEST" }, "output_file"],
    ["run_analysis", { code: "result = 1", output: "$DEST" }, "output alias"],
    ["run_analysis", { code: "x = 1", script: "$DEST" }, "saved script"]
  ];
  const fill = (args: Record<string, unknown>, dest: string) =>
    Object.fromEntries(
      Object.entries(args).map(([key, value]) => [key, value === "$DEST" ? dest : value])
    );

  it.each(WRITERS)("%s (%#) asks for a destination outside the workspace", (tool, args) => {
    const verdict = evaluateWriteCallBoundary({
      toolName: tool,
      args: fill(args, "/elsewhere/out.bin"),
      workspaceRoot: "/ws"
    });
    expect(verdict?.decision).toBe("ask");
  });

  it.each(WRITERS)("%s (%#) asks for consent before a settings file", (tool, args) => {
    const verdict = evaluateWriteCallBoundary({
      toolName: tool,
      args: fill(args, ".claude/settings.json"),
      workspaceRoot: "/ws"
    });
    expect(verdict?.decision).toBe("ask");
    expect(verdict?.alwaysAsk).toBe(true);
  });

  it("lets an inside destination through", () => {
    for (const [tool, args] of WRITERS) {
      const verdict = evaluateWriteCallBoundary({
        toolName: tool,
        args: fill(args, "artifacts/out.txt"),
        workspaceRoot: "/ws"
      });
      expect(verdict?.decision, tool).toBe("allow");
    }
  });
});

describe("git control entries are guarded in every git dir", () => {
  const writers = ["workspace_write", "workspace_create"];
  const gitDirs = [
    ".git",
    ".git/modules/lib",
    ".git/modules/lib/modules/inner",
    ".git/worktrees/feature",
    "vendor/nested/.git",
    "vendor/nested/.git/modules/sub",
    "vendor/nested/.git/worktrees/wt"
  ];
  const verdict = (root: string, target: string, toolName: string) =>
    evaluatePathBoundary({ path: target, toolName, workspaceRoot: root }).decision;

  it("asks for every declared control name under every kind of git dir", () => {
    const root = realpathSync(makeTempDirSync("mokun-boundary-gitdirs-"));
    for (const gitDir of gitDirs) {
      for (const entry of GIT_CONTROL_ENTRIES) {
        const target = `${gitDir}/${entry.name}${entry.kind === "dir" ? "/pre-commit" : ""}`;
        for (const toolName of writers) {
          expect(verdict(root, target, toolName), `${toolName} ${target}`).toBe("ask");
        }
      }
    }
  });

  it("leaves the rest of a git dir and ordinary files writable", () => {
    const root = realpathSync(makeTempDirSync("mokun-boundary-gitdirs-"));
    for (const target of [
      ".git/refs/heads/config",
      ".git/modules/lib/refs/heads/config",
      ".git/modules/lib/HEAD",
      ".git/worktrees/feature/HEAD",
      "src/config",
      "hooks/pre-commit",
      "src/commondir"
    ]) {
      expect(verdict(root, target, "workspace_write"), target).toBe("allow");
    }
  });

  it("judges a link on the real git control file it lands on", () => {
    const root = realpathSync(makeTempDirSync("mokun-boundary-gitlink-"));
    mkdirSync(path.join(root, ".git"), { recursive: true });
    mkdirSync(path.join(root, "artifacts"));
    symlinkSync(path.join(root, ".git", "commondir"), path.join(root, "artifacts", "x.md"));
    expect(verdict(root, "artifacts/x.md", "workspace_write")).toBe("ask");
  });
});

describe("harness-owned delete message", () => {
  it("tells a delete how to remove its own leftover instead of blaming a scanner", () => {
    const verdict = evaluatePathBoundary({
      path: ".mokun/debug.py",
      toolName: "workspace_delete",
      workspaceRoot: "/work/proj"
    });
    expect(verdict.decision).toBe("deny");
    expect(verdict.message).toContain("shell_exec");
    expect(verdict.message).not.toContain("SCANNING");
    const write = evaluatePathBoundary({
      path: ".mokun/debug.py",
      toolName: "workspace_write",
      workspaceRoot: "/work/proj"
    });
    expect(write.message).toContain("SCANNING");
  });
});

describe("consent-bearing target spellings", () => {
  it("normalizes trailing slashes, also 100 KB of them", () => {
    const plain = consentBearingTarget(".claude/settings.json", "/work/proj");
    expect(plain).toBeDefined();
    expect(consentBearingTarget(`.claude/settings.json${"/".repeat(100_000)}`, "/work/proj")).toBe(
      plain
    );
  });
});
