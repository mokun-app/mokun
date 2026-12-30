import { pathToFileURL } from "node:url";

import { describe, expect, it } from "vitest";

import {
  IPC_COMPANION_SCRUBBED_METHODS,
  companionPathLabel,
  companionPathScope,
  scrubCompanionResult,
  scrubCompanionValue,
  scrubCompanionValueOnce
} from "./companion-path-scrub.js";
import { createIpcActionRouter } from "./action-router.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";
import { assertIpcMethodAuthorized } from "./method-risk-map.js";
import { projectSnapshotForCompanion } from "./companion-snapshot.js";
import { localizeStateSnapshotForTier } from "./localized-state.js";
import type { StateSnapshot } from "./state-snapshot-types.js";

const REPO = "/Volumes/dev/acme-shop";
const TREE = "/Volumes/dev/acme-shop-tree";
const CHAT = "/Volumes/app/Chat Projects/Projects/notes/chats/s1";
const HOME = "/Volumes/home/ada";
const scope = companionPathScope([REPO, TREE, CHAT, "/Volumes/app"], HOME);

describe("scrubCompanionValue", () => {
  it("rewrites known roots to relative paths wherever they appear in a string", () => {
    expect(scrubCompanionValue(`${REPO}/src/cart.ts`, scope)).toBe("src/cart.ts");
    expect(scrubCompanionValue(`wrote ${REPO}/a.ts and ${TREE}/b.ts`, scope)).toBe(
      "wrote a.ts and b.ts"
    );
    expect(scrubCompanionValue(`${CHAT}/report.md`, scope)).toBe("report.md");
    expect(scrubCompanionValue(`cwd=${REPO}\n`, scope)).toBe("cwd=acme-shop\n");
  });

  it("does not touch a longer folder that merely starts with a root", () => {
    expect(scrubCompanionValue(`${REPO}-old/x.ts`, scope)).toBe(`${REPO}-old/x.ts`);
    expect(scrubCompanionValue(`/mnt${REPO}/x.ts`, scope)).toBe(`/mnt${REPO}/x.ts`);
  });

  it("turns a file link into a relative one and the home into ~", () => {
    expect(scrubCompanionValue(`[a](file://${REPO}/src/a.ts#L4)`, scope)).toBe("[a](src/a.ts#L4)");
    expect(scrubCompanionValue(`${HOME}/Downloads/x.pdf`, scope)).toBe("~/Downloads/x.pdf");
  });

  it("turns a file link into a folder with a blank in its name into a relative one", () => {
    const link = (file: string) => pathToFileURL(file).href;
    expect(link(CHAT)).toContain("Chat%20Projects");
    expect(
      scrubCompanionValue(
        `[plan](${link(`${CHAT}/artifacts/my plan.md`)}) ![lake](${link(`${CHAT}/artifacts/lake.png`)})`,
        scope
      )
    ).toBe("[plan](artifacts/my%20plan.md) ![lake](artifacts/lake.png)");
    expect(scrubCompanionValue(`[folder](${link(CHAT)}-old/a.md)`, scope)).toBe(
      `[folder](Chat%20Projects/Projects/notes/chats/s1-old/a.md)`
    );
  });

  it("names a path-valued field outside every root by its file name only", () => {
    const out = scrubCompanionValue(
      {
        resolvedPath: "/etc/hosts",
        writtenPaths: [`${REPO}/a.ts`, "/opt/x/y.log"],
        note: "/etc/x"
      },
      scope
    );
    expect(out).toEqual({
      resolvedPath: "hosts",
      writtenPaths: ["a.ts", "y.log"],
      note: "/etc/x"
    });
  });

  it("returns the same object when nothing changed, and one scrubbed object per original", () => {
    const clean = { a: ["x", { b: "y" }] };
    expect(scrubCompanionValue(clean, scope)).toBe(clean);
    const dirty = { path: `${REPO}/z.ts` };
    const once = scrubCompanionValueOnce(dirty, scope);
    expect(once).toEqual({ path: "z.ts" });
    expect(scrubCompanionValueOnce(dirty, scope)).toBe(once);
  });

  it("ignores a one-character root so a bare slash cannot relativise everything", () => {
    expect(companionPathScope(["/", ""]).roots).toEqual([]);
  });

  it("labels a path by root, else by file name", () => {
    expect(companionPathLabel(REPO, scope)).toBe("acme-shop");
    expect(companionPathLabel(`${REPO}/src`, scope)).toBe("src");
    expect(companionPathLabel("/somewhere/else/tool.sh", scope)).toBe("tool.sh");
  });
});

describe("scrubCompanionResult", () => {
  it("scrubs transcript reads and leaves catalog rows alone", () => {
    const body = { messages: [{ presentation: { resolvedPath: `${REPO}/src/a.ts` } }] };
    expect(scrubCompanionResult("peekSession", body, scope)).toEqual({
      messages: [{ presentation: { resolvedPath: "src/a.ts" } }]
    });
    const rows = { workspaceRoot: `${REPO}` };
    expect(scrubCompanionResult("listProjects", rows, scope)).toBe(rows);
    expect(IPC_COMPANION_SCRUBBED_METHODS.has("fetchTurnDetails")).toBe(true);
  });

  it("is refused for the record export a phone must not read", () => {
    expect(() =>
      assertIpcMethodAuthorized("exportSession", "companion", { format: "json" })
    ).toThrow(/may not export the stored record/);
    expect(() =>
      assertIpcMethodAuthorized("exportSession", "companion", { format: "markdown" })
    ).not.toThrow();
  });
});

function baseSnapshot(overrides: Record<string, unknown>): StateSnapshot {
  return {
    sessionId: "s1",
    messages: [],
    workspaceRoot: REPO,
    workingCopyRoot: TREE,
    workingFolder: "/Volumes/other/granted-folder",
    workspaceSummary: `Project at ${REPO}; tree ${TREE}`,
    gitStrip: { root: REPO, repoName: "acme-shop", branch: "main", additions: 1, deletions: 2 },
    pendingPermission: undefined,
    pendingUserInput: undefined,
    agentsStatus: null,
    liveTurnPresentation: null,
    ...overrides
  } as unknown as StateSnapshot;
}

describe("projectSnapshotForCompanion", () => {
  it("names the folders and keeps no root prefix anywhere in the wire JSON", () => {
    const wire = baseSnapshot({
      messages: [
        {
          id: "m1",
          text: `see [file](file://${REPO}/src/a.ts#L9)`,
          presentation: { resolvedPath: `${REPO}/src/a.ts`, detail: { output: `ok ${TREE}/x\n` } }
        }
      ],
      liveTurnPresentation: { steps: [{ targetPath: `${CHAT}/draft.md` }] },
      attachments: [{ name: "a.png", path: `${HOME}/Pictures/a.png` }]
    });
    const out = projectSnapshotForCompanion(wire, scope);
    expect(out.workspaceRoot).toBe("acme-shop");
    expect(out.workingFolder).toBe("granted-folder");
    expect(out.workingCopyRoot).toBe("acme-shop-tree");
    expect(out.gitStrip?.root).toBe("acme-shop");
    const json = JSON.stringify(out);
    for (const root of [REPO, TREE, CHAT, HOME, "/Volumes/other"]) {
      expect(json.includes(root), root).toBe(false);
    }
  });

  it("hands the phone the ask's diff with no Mac location in it", () => {
    const diff = [
      "--- src/cart.ts",
      "+++ src/cart.ts",
      "@@ -1,1 +1,1 @@",
      `-const root = "${REPO}/assets";`,
      `+const root = "${HOME}/assets";`
    ].join("\n");
    const wire = baseSnapshot({
      pendingPermission: {
        toolCallId: "c2",
        toolName: "workspace_replace",
        reason: "edit a file",
        presentation: { title: "Allow?", subtitle: "", diff, alwaysLabel: "", alwaysOptions: [] }
      }
    });
    const shown = projectSnapshotForCompanion(wire, scope).pendingPermission?.presentation.diff;
    expect(shown).toContain("--- src/cart.ts\n+++ src/cart.ts");
    expect(shown).toContain('-const root = "assets";');
    expect(shown).toContain('+const root = "~/assets";');
  });

  it("keeps what an approval chip renders and shows the remember target as a label", () => {
    const wire = baseSnapshot({
      pendingPermission: {
        toolCallId: "c1",
        toolName: "shell_exec",
        reason: `Run a command in ${REPO}`,
        command: `cat ${REPO}/package.json`,
        commandSegments: [`cat ${REPO}/package.json`],
        suggestedPrefixes: ["cat"],
        safetyWarning: "reads a file",
        safetyLevel: "caution",
        purpose: `Check the scripts of ${TREE}`,
        rememberPathPrefix: `${REPO}/src`,
        rememberRule: { rule: `Read(${REPO}/**)`, label: "this project" },
        requestedBy: { id: "a1", name: "Reviewer" },
        presentation: {
          title: "Write outside the project",
          subtitle: `${REPO}/src`,
          alwaysLabel: "Always",
          alwaysOptions: [
            {
              id: "path",
              kind: "path",
              label: `Anything inside ${REPO}/src`,
              help: `Always allow writes in ${REPO}/src`,
              value: `${REPO}/src`
            }
          ]
        }
      }
    });
    const ask = projectSnapshotForCompanion(wire, scope).pendingPermission;
    expect(ask).toMatchObject({
      toolCallId: "c1",
      toolName: "shell_exec",
      command: "cat package.json",
      commandSegments: ["cat package.json"],
      suggestedPrefixes: ["cat"],
      safetyWarning: "reads a file",
      safetyLevel: "caution",
      purpose: "Check the scripts of acme-shop-tree",
      rememberPathPrefix: "src",
      rememberRule: { rule: "Read(**)", label: "this project" },
      requestedBy: { id: "a1", name: "Reviewer" },
      presentation: {
        subtitle: "src",
        alwaysOptions: [{ kind: "path", label: "Anything inside src", value: "src" }]
      }
    });
    expect(JSON.stringify(ask)).not.toContain("/Volumes");
  });

  it("drops the folder tree and file pickers of a question, keeps its options", () => {
    const wire = baseSnapshot({
      pendingUserInput: {
        id: "q1",
        question: `Which folder under ${REPO}?`,
        options: [{ id: "a", label: "Alpha", description: `${REPO}/alpha` }],
        allowFreeform: true,
        tree: [{ name: "src", value: `${REPO}/src`, children: [] }],
        allowFiles: true,
        allowDirectories: true
      }
    });
    const out = projectSnapshotForCompanion(wire, scope);
    expect(out.pendingUserInput).toEqual({
      id: "q1",
      question: "Which folder under acme-shop?",
      options: [{ id: "a", label: "Alpha", description: "alpha" }],
      allowFreeform: true
    });
  });

  it("without any known root still names every location by file name", () => {
    const out = projectSnapshotForCompanion(baseSnapshot({}));
    expect(out.workspaceRoot).toBe("acme-shop");
    expect(out.workingFolder).toBe("granted-folder");
  });

  it("keeps a dialog the same object while it stays, and the local tier untouched", () => {
    const wire = baseSnapshot({
      pendingPermission: {
        toolCallId: "c1",
        toolName: "t",
        reason: `in ${REPO}`,
        presentation: { title: "Allow?", subtitle: "", alwaysLabel: "", alwaysOptions: [] }
      }
    });
    const first = projectSnapshotForCompanion(wire, scope);
    const second = projectSnapshotForCompanion(wire, scope);
    expect(second.pendingPermission).toBe(first.pendingPermission);
    expect(localizeStateSnapshotForTier(wire, "en", "local", undefined, scope).workspaceRoot).toBe(
      REPO
    );
    expect(
      localizeStateSnapshotForTier(wire, "en", "companion", undefined, scope).workspaceRoot
    ).toBe("acme-shop");
  });
});

describe("a companion read through the action router", () => {
  const deps = {
    store: { getState: () => ({ sessionId: "s1" }) },
    companionPathRoots: (id?: string) => ({
      roots: id === "code-1" ? [REPO] : [],
      home: HOME
    })
  } as unknown as IpcServerDeps;
  const body = {
    success: true,
    messages: [
      {
        id: "m1",
        text: `edited ${REPO}/src/cart.ts`,
        presentation: { resolvedPath: `${REPO}/src/cart.ts`, targetPath: `${REPO}/src/cart.ts` },
        results: [{ output: `$ ls ${REPO}\nREADME.md\n${HOME}/.npmrc` }]
      }
    ]
  };
  const processors = [
    { name: "stub", handle: async () => ({ handled: true as const, result: body }) }
  ];

  it("leaves no root or home prefix anywhere in a transcript read", async () => {
    const router = createIpcActionRouter(
      {
        deps,
        clientAuthTier: "companion",
        broadcastState: () => {},
        broadcastSessionListUpdated: () => {},
        resolveMemoryWorkspaceHash: () => "w"
      },
      processors
    );
    for (const method of [
      "peekSession",
      "fetchOlderMessages",
      "fetchTurnDetails",
      "fetchMessageDetails"
    ]) {
      const params = { id: "code-1", beforeOrder: 5, turnId: "t", messageId: "m1" };
      const json = JSON.stringify(await router.execute(method, params));
      expect(json.includes(REPO), method).toBe(false);
      expect(json.includes(HOME), method).toBe(false);
      expect(json).toContain("src/cart.ts");
    }
  });

  it("changes nothing for the local tier", async () => {
    const router = createIpcActionRouter(
      {
        deps,
        broadcastState: () => {},
        broadcastSessionListUpdated: () => {},
        resolveMemoryWorkspaceHash: () => "w"
      },
      processors
    );
    expect(JSON.stringify(await router.execute("peekSession", { id: "code-1" }))).toContain(REPO);
  });
});
