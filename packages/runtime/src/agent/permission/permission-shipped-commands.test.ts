// What the shipped allow list answers without a sandbox, and what a dialog offers for the rest.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { defaultSettings } from "../../settings/default-settings.js";
import { resolvePermissionAskPreflight } from "./permission-ask-policy.js";
import type { PermissionAskPreflightInput } from "./permission-ask-types.js";

const project = makeTempDirSync("shipped-project-");
const granted = makeTempDirSync("shipped-granted-");
const elsewhere = makeTempDirSync("shipped-elsewhere-");
mkdirSync(path.join(project, "src"));
writeFileSync(path.join(project, "src", "a.ts"), "export {};\n");
writeFileSync(path.join(project, "notes.md"), "notes\n");

const shipped = defaultSettings.allowedCommands;

function ask(
  command: string,
  own: string[] = [],
  extra: Partial<PermissionAskPreflightInput> = {},
  args: Record<string, unknown> = {}
) {
  return resolvePermissionAskPreflight({
    askReason: "",
    workspaceRoot: project,
    osSandboxActive: false,
    shellAutoApprove: false,
    approvalMode: "ask",
    allowedCommands: [...shipped, ...own],
    toolName: "shell_exec",
    toolArgumentsJson: JSON.stringify({ command, ...args }),
    ...extra
  });
}

function offered(command: string, own: string[] = []): string[] {
  const verdict = ask(command, own);
  if (verdict.kind !== "ask") throw new Error(`${command} was not asked for`);
  return verdict.prompt.suggestedPrefixes;
}

describe("the shipped commands without a sandbox", () => {
  it.each([
    "ls",
    "ls *.md",
    "ls -R src",
    "cat src/*.ts",
    'grep -rn "a.*b" src',
    "cd src && ls -la | head -5",
    `cat ${project}/notes.md`,
    'echo "exit: $?"'
  ])("answer `%s` in the project", (command) => {
    expect(ask(command).kind).toBe("allow");
  });

  it.each([
    "cat /etc/hosts",
    `ls ${elsewhere}`,
    "ls ~",
    "cat ../notes.md",
    `cd ${elsewhere} && ls`,
    "cat $NOTES",
    "tail -n 5 /var/log/sample.log"
  ])("do not answer `%s`", (command) => {
    expect(ask(command).kind).toBe("ask");
  });

  it("follow the folder the shell starts in and the folders the chat was granted", () => {
    const shellReach = { startDirectory: granted, writeRoots: [granted] };
    expect(ask(`cat ${granted}/list.txt`).kind).toBe("ask");
    expect(ask(`cat ${granted}/list.txt`, [], { shellReach }).kind).toBe("allow");
    expect(ask("ls *", [], { shellReach }).kind).toBe("allow");
    expect(ask("ls", [], {}, { working_directory: elsewhere }).kind).toBe("ask");
  });

  it("go along with the user's own prefix on one line", () => {
    expect(ask("cd src && npm test 2>&1 | tail -20", ["npm test"]).kind).toBe("allow");
    expect(ask("npm test | tail -20 /etc/hosts", ["npm test"]).kind).toBe("ask");
  });
});

describe("the user's own prefixes", () => {
  it("answer everywhere", () => {
    expect(ask("cat /etc/hosts", ["cat /etc/hosts"]).kind).toBe("allow");
    expect(ask(`cd ${elsewhere} && npm test`, [`cd ${elsewhere}`, "npm test"]).kind).toBe("allow");
  });
});

describe("what the dialog offers", () => {
  it.each([
    "cat /etc/hosts",
    `cd ${elsewhere} && npm test | tail -5`,
    "npm run build -- --watch",
    "node scripts/check.mjs && cat /etc/hosts"
  ])("answers `%s` the next time once it is stored", (command) => {
    const rules = offered(command);
    expect(rules.length).toBeGreaterThan(0);
    expect(rules.some((rule) => shipped.includes(rule))).toBe(false);
    expect(ask(command, rules).kind).toBe("allow");
  });

  it("names only what is not answered yet", () => {
    expect(offered("cd src && npm run build | tail -5")).toEqual(["npm run build"]);
    expect(offered("npm test && npm run lint", ["npm test"])).toEqual(["npm run lint"]);
  });
});
