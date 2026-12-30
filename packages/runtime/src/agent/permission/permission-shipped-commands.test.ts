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

function promptOf(command: string, own: string[] = []) {
  const verdict = ask(command, own);
  if (verdict.kind !== "ask") throw new Error(`${command} was not asked for`);
  return verdict.prompt;
}

const offered = (command: string, own?: string[]) => promptOf(command, own).suggestedPrefixes;
const programs = (command: string, own?: string[]) => promptOf(command, own).programPrefixes;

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

describe("a shipped command the user allowed everywhere", () => {
  it("answers outside the project, the other shipped ones still do not", () => {
    const extra = { shippedEverywhere: ["cat"] };
    expect(ask("cat /etc/hosts", [], extra).kind).toBe("allow");
    expect(ask("cat /etc/hosts | tail -3", [], extra).kind).toBe("allow");
    expect(ask("ls /etc", [], extra).kind).toBe("ask");
    expect(ask("cat .env", [], extra).kind).toBe("ask");
  });
});

describe("the wide choice", () => {
  it.each([
    ["npm run build", ["npm"]],
    ["make", ["make"]],
    ["git pull && npm test", ["git", "npm"]],
    ["CI=1 npm test", ["CI=1 npm"]],
    ["cat /etc/hosts", ["cat"]],
    ["npm test || true", ["npm"]]
  ])("for `%s` is every command of its programs", (command, expected) => {
    expect(programs(command)).toEqual(expected);
    const extra = { shippedEverywhere: expected.filter((name) => shipped.includes(name)) };
    expect(ask(command, expected, extra).kind).toBe("allow");
  });

  it("still leaves a destructive command to the user", () => {
    expect(ask("git reset --hard", ["git"]).kind).toBe("ask");
    expect(programs("git reset --hard")).toEqual([]);
  });

  it("of git leaves a push to the user, who can allow it by name", () => {
    expect(ask("git push origin main", ["git"]).kind).toBe("ask");
    expect(promptOf("git push origin main", ["git"]).suggestedPrefixes).toEqual(["git push"]);
    expect(programs("git push origin main")).toEqual([]);
    expect(ask("git push origin main", ["git push"]).kind).toBe("allow");
  });

  it("is left out where it says no more than the narrow one, or names no program", () => {
    expect(offered("pytest tests")).toEqual(["pytest"]);
    expect(programs("pytest tests")).toEqual([]);
    expect(programs("$TOOL run")).toEqual([]);
    expect(programs("for f in a b; do npm test; done")).toEqual([]);
  });
});

describe("a command no stored prefix can answer", () => {
  it.each(["npm run build > log.txt", "(npm test)", "find / -name sample.txt"])(
    "gets no offer for `%s`",
    (command) => {
      expect(offered(command)).toEqual([]);
      expect(programs(command)).toEqual([]);
    }
  );
});

describe("a line no rule can cover", () => {
  it.each([
    "echo tide > note.txt && cat note.txt",
    "make deploy-$(date +%s)",
    "cat > /tmp/probe.mjs <<'EOF'\nlet a = 1;\nEOF"
  ])("is marked as asked each time: `%s`", (command) => {
    const prompt = promptOf(command);
    expect(prompt.suggestedPrefixes).toEqual([]);
    expect(prompt.asksEachTime).toBe(true);
  });

  it("is not said of a line that can be remembered", () => {
    expect(promptOf("npm run build && npm test").asksEachTime).toBeUndefined();
  });
});
