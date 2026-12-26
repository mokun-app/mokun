import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import { APPROVAL_MODES } from "../../permissions/approval-mode.js";
import { DEFAULT_TOOL_RISK_MAP } from "../turn/tool-call/tool-risk-map.js";
import { createPermissionMiddleware } from "./permission-middleware.js";
import { parsePermissionRule } from "../../permissions/permission-rule-parse.js";
import { callPathSubject } from "./permission-call-subject.js";

const call = (name: string, args: Record<string, unknown>) => ({
  id: `c-${name}`,
  type: "function" as const,
  function: { name, arguments: JSON.stringify(args) }
});

function run(
  mode: (typeof APPROVAL_MODES)[number],
  root: string,
  tool: ReturnType<typeof call>,
  writeRoots?: () => string[]
) {
  const asked: string[] = [];
  const middleware = createPermissionMiddleware(
    new PermissionPolicyEngine([]),
    {
      ask: (async (_call: unknown, reason: string) => {
        asked.push(reason);
        return false;
      }) as never
    },
    DEFAULT_TOOL_RISK_MAP,
    undefined,
    undefined,
    undefined,
    root,
    undefined,
    undefined,
    () => ({
      osSandboxActive: false,
      shellAutoApprove: false,
      allowedCommands: [],
      approvalMode: mode
    }),
    undefined,
    undefined,
    undefined,
    undefined,
    writeRoots
  )!;
  return middleware(async () => "ran")!(tool).then((result) => ({ result, asked }));
}

describe("path-boundary verdicts are never answered by an approval mode", () => {
  const root = makeTempDirSync("boundary-modes-");
  writeFileSync(join(root, ".env"), "TOKEN=abc\n");
  const outsideDir = makeTempDirSync("boundary-modes-outside-");

  for (const mode of APPROVAL_MODES) {
    it(`${mode}: credential read (alwaysAsk) asks`, async () => {
      const { result, asked } = await run(mode, root, call("workspace_read", { path: ".env" }));
      expect(result).not.toBe("ran");
      if (mode !== "plan") expect(asked).toHaveLength(1);
    });

    it(`${mode}: outside-workspace write asks`, async () => {
      const target = join(outsideDir, "x.plist");
      const { result, asked } = await run(
        mode,
        root,
        call("workspace_create", { path: target, content: "x" })
      );
      expect(result).not.toBe("ran");
      if (mode !== "plan") expect(asked).toHaveLength(1);
    });

    it(`${mode}: consent-bearing config write asks`, async () => {
      const { result, asked } = await run(
        mode,
        root,
        call("workspace_create", { path: ".claude/settings.json", content: "{}" })
      );
      expect(result).not.toBe("ran");
      if (mode !== "plan") expect(asked).toHaveLength(1);
    });

    it(`${mode}: harness-owned path is denied without a dialog`, async () => {
      const { result, asked } = await run(
        mode,
        root,
        call("workspace_create", { path: ".mokun/state.json", content: "x" })
      );
      expect(result).not.toBe("ran");
      expect(asked).toHaveLength(0);
    });
  }

  it("full-auto still lets an ordinary outside read run", async () => {
    const { result, asked } = await run(
      "full-auto",
      root,
      call("workspace_read", { path: join(outsideDir, "notes.txt") })
    );
    expect(result).toBe("ran");
    expect(asked).toHaveLength(0);
  });
});

describe("granted write folders", () => {
  const root = makeTempDirSync("boundary-grants-");
  const granted = makeTempDirSync("boundary-grants-write-");
  const readOnly = makeTempDirSync("boundary-grants-read-");
  const write = (dir: string) =>
    call("workspace_create", { path: join(dir, "note.md"), content: "x" });

  for (const mode of ["accept-edits", "full-auto"] as const) {
    it(`${mode}: an absolute write into a write grant runs without a question`, async () => {
      const { result, asked } = await run(mode, root, write(granted), () => [granted]);
      expect(result).toBe("ran");
      expect(asked).toHaveLength(0);
    });

    it(`${mode}: a folder that is not among the write grants still asks`, async () => {
      const { result, asked } = await run(mode, root, write(readOnly), () => [granted]);
      expect(result).not.toBe("ran");
      expect(asked).toHaveLength(1);
    });
  }
});

interface RunOptions {
  engine?: PermissionPolicyEngine;
  workingFolders?: () => string[];
  writeRoots?: () => string[];
  readRoots?: () => string[];
  hookAllowed?: boolean;
}

function runWith(root: string, tool: ReturnType<typeof call>, options: RunOptions) {
  const asked: string[] = [];
  const middleware = createPermissionMiddleware(
    options.engine ?? new PermissionPolicyEngine([]),
    {
      ask: (async (_call: unknown, reason: string) => {
        asked.push(reason);
        return false;
      }) as never
    },
    DEFAULT_TOOL_RISK_MAP,
    undefined,
    undefined,
    undefined,
    root,
    options.workingFolders,
    undefined,
    () => ({
      osSandboxActive: false,
      shellAutoApprove: false,
      allowedCommands: [],
      approvalMode: "accept-edits" as const
    }),
    options.hookAllowed ? () => true : undefined,
    undefined,
    undefined,
    options.readRoots,
    options.writeRoots
  )!;
  return middleware(async () => "ran")!(tool).then((result) => ({ result, asked }));
}

const CONTROL_FILES = [
  ".mokun/hooks.json",
  ".mokun/hooks/pre.sh",
  ".claude/settings.json",
  ".claude/settings.local.json",
  ".claude/hooks/pre.sh",
  ".git/hooks/pre-commit",
  ".git/config",
  ".mokun/permissions.json",
  ".mokun/permissions.local.json",
  ".mokun/settings.json"
];

describe("project control files are guarded under every write root", () => {
  const workspace = makeTempDirSync("boundary-matrix-ws-");
  const folder = makeTempDirSync("boundary-matrix-root-");
  const rootKinds: [string, string, RunOptions][] = [
    ["workspace", workspace, {}],
    ["working folder", folder, { workingFolders: () => [folder] }],
    ["session write grant", folder, { writeRoots: () => [folder] }],
    [
      "remembered write rule",
      folder,
      {
        engine: new PermissionPolicyEngine([
          { id: "remembered", decision: "allow", pathPrefix: folder, access: "write" }
        ])
      }
    ]
  ];

  for (const [kind, base, options] of rootKinds) {
    it.each(CONTROL_FILES)(`${kind}: write to %s asks or is refused`, async (rel) => {
      const target = kind === "workspace" ? rel : join(base, rel);
      const { result } = await runWith(
        workspace,
        call("workspace_create", { path: target, content: "x" }),
        options
      );
      expect(result).not.toBe("ran");
      expect(String(result)).toMatch(/^\[BLOCKED: (user_consent_required|harness_owned_path)\]/);
    });
  }

  it("an ordinary file in a granted folder still runs", async () => {
    const { result } = await runWith(
      workspace,
      call("workspace_create", { path: join(folder, "src", "a.ts"), content: "x" }),
      { writeRoots: () => [folder] }
    );
    expect(result).toBe("ran");
  });
});

describe("credential reads ask under every read root", () => {
  const workspace = makeTempDirSync("boundary-cred-ws-");
  const folder = makeTempDirSync("boundary-cred-root-");
  for (const dir of [workspace, join(folder, ".ssh"), folder]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(workspace, ".env"), "TOKEN=abc\n");
  writeFileSync(join(folder, ".env"), "TOKEN=abc\n");
  writeFileSync(join(folder, ".ssh", "id_rsa"), "key");
  const remembered = new PermissionPolicyEngine([
    { id: "remembered-read", decision: "allow", pathPrefix: folder, access: "read" }
  ]);
  const cases: [string, string, RunOptions][] = [
    ["workspace", ".env", {}],
    ["read root", join(folder, ".env"), { readRoots: () => [folder] }],
    ["read root key store", join(folder, ".ssh", "id_rsa"), { readRoots: () => [folder] }],
    ["working folder", join(folder, ".env"), { workingFolders: () => [folder] }],
    ["remembered read rule", join(folder, ".env"), { engine: remembered }]
  ];
  it.each(cases)("%s: %s is asked about or refused, never run", async (kind, path, options) => {
    const { result, asked } = await runWith(workspace, call("workspace_read", { path }), options);
    expect(result).not.toBe("ran");
    // A folder no root holds is refused outright (credential store); every root asks.
    expect(asked).toHaveLength(kind === "remembered read rule" ? 0 : 1);
  });
});

describe("a write subject is a write", () => {
  const workspace = makeTempDirSync("boundary-subject-ws-");
  const outside = makeTempDirSync("boundary-subject-out-");
  it.each([
    ["download_file", { url: "https://example.com/a.bin", dest: join(outside, "a.bin") }],
    ["workspace_rename_symbol", { symbol: "a", new_name: "b", paths: [outside] }]
  ])("%s outside the workspace asks, as a write", async (name, args) => {
    const subject = callPathSubject(name, JSON.stringify(args));
    expect(subject.subjectAccess).toBe("write");
    const { result, asked } = await runWith(workspace, call(name, args), {});
    expect(result).not.toBe("ran");
    expect(asked).toHaveLength(1);
  });
});

describe("a PreToolUse hook allow answers default asks only", () => {
  const workspace = makeTempDirSync("boundary-hook-ws-");
  const tool = call("workspace_create", { path: "src/a.ts", content: "x" });
  it("answers the approval-mode ask", async () => {
    const { result } = await runWith(workspace, tool, { hookAllowed: true });
    expect(result).toBe("ran");
  });
  it("does not answer a settings ask rule", async () => {
    const engine = new PermissionPolicyEngine([]);
    engine.setSettingsRules(workspace, [parsePermissionRule("Write", "ask", "project")!]);
    const { result, asked } = await runWith(workspace, tool, { engine, hookAllowed: true });
    expect(result).not.toBe("ran");
    expect(asked).toHaveLength(1);
  });
});
