import { afterEach, describe, expect, it } from "vitest";
import {
  resetShellSandboxRuntimeConfig,
  setShellSandboxRuntimeConfig
} from "../sandbox/sandbox-runtime-config.js";
import {
  chatShellSandboxClosed,
  escalationGrantCovers,
  sessionEscalationRule,
  downgradedEscalation,
  widenedRunNote
} from "./session-shell-escalation.js";
import { createSessionShellGrants } from "./session-shell-grants.js";
import { isGrantedHost, setProxyHostGrant } from "../sandbox/registry-proxy-grants.js";
import {
  gitGrantKey,
  parseSessionGitRule,
  parseSessionMcpRule,
  parseSessionShellRule,
  sessionGitRule,
  sessionMcpRule,
  parseWideningRule,
  wideningRule,
  sessionShellLabel,
  sessionShellRule
} from "./session-shell-rules.js";

describe("sessionShellRule", () => {
  it("labels programs only and keeps the full prefixes in the rule", () => {
    const prefixes = [
      "docker ps --format '{{.Names}}'",
      "lsof -iTCP -sTCP:LISTEN",
      "grep -E ':(1|2)\\b'"
    ];
    const rule = sessionShellRule(prefixes);
    expect(rule?.label).toBe("docker ps, lsof, grep");
    expect(parseSessionShellRule(rule?.rule ?? "")).toEqual(prefixes);
  });

  it("dedupes and caps the label with +N", () => {
    expect(
      sessionShellLabel([
        "npm test -- a",
        "npm test -- b",
        "git status",
        "ls -la",
        "cat x",
        "wc -l"
      ])
    ).toBe("npm test, git status, ls +2");
  });

  it("stops at path-like arguments and returns undefined for no prefixes", () => {
    expect(sessionShellLabel(["./scripts/run.sh"])).toBe("./scripts/run.sh");
    expect(sessionShellLabel(["make build ./out"])).toBe("make build");
    expect(sessionShellRule([])).toBeUndefined();
  });

  it("names the program after `set -e`, not the set", () => {
    expect(sessionShellLabel(["set -e; npm test"])).toBe("npm test");
  });

  it("names the program a cd-prefixed line runs, not the cd", () => {
    expect(
      sessionShellLabel([
        'cd /Users/alice/projects/demo && curl -sL -o /tmp/list.html "https://events.example.org/list"'
      ])
    ).toBe("curl");
    expect(
      sessionShellLabel([
        "cd /Users/alice/projects/demo && API_DSN= venv/bin/python manage.py check 2>&1 | tail -5"
      ])
    ).toBe("venv/bin/python manage.py check");
    expect(sessionShellLabel(["cd /Users/alice/projects/demo"])).toBe("cd");
  });
});

describe("sandbox widening grants", () => {
  const env = "/Users/alice/projects/demo/.env";
  const apiEnv = "/Users/alice/projects/demo/api/.env";
  const command = "venv/bin/python manage.py migrate";

  it("labels files by base name (parent folder on a clash) and hosts, and round-trips", () => {
    const widening = { credentialFiles: [env, apiEnv], hosts: ["events.example.org"] };
    const rule = wideningRule(widening);
    expect(rule?.label).toBe("demo/.env, api/.env, events.example.org");
    expect(parseWideningRule(rule?.rule ?? "")).toEqual(widening);
    expect(wideningRule({ credentialFiles: [], hosts: [] })).toBeUndefined();
    expect(parseSessionShellRule(rule?.rule ?? "")).toBeUndefined();
    expect(parseWideningRule('session-shell:["npm test"]')).toBeUndefined();
    expect(parseWideningRule("Bash(npm test:*)")).toBeUndefined();
  });

  it("offers a denial's facts until the user allowed them", () => {
    const grants = createSessionShellGrants();
    grants.noteDenied({ credentialFiles: [env], hosts: ["events.example.org"] }, ` ${command} `);
    expect(grants.pending(command)).toEqual({
      credentialFiles: [env],
      hosts: ["events.example.org"]
    });
    const rule = wideningRule(grants.pending(command))!;
    expect(grants.remember(rule.rule)).toBe(true);
    expect(grants.granted()).toEqual({ credentialFiles: [env], hosts: ["events.example.org"] });
    expect(grants.pending(command)).toEqual({ credentialFiles: [], hosts: [] });
  });

  it("offers them for another wording that runs the denied program", () => {
    const grants = createSessionShellGrants();
    const none = { credentialFiles: [], hosts: [] };
    // What a model does: probe, get denied, then escalate a longer line.
    grants.noteDenied(
      { credentialFiles: [env], hosts: [] },
      "venv/bin/python manage.py check 2>&1 | tail -20"
    );
    for (const reworded of [
      "cd /Users/alice/projects/demo && venv/bin/python manage.py check && venv/bin/python manage.py test events --keepdb 2>&1 | tail -40",
      "venv/bin/python manage.py test events | grep -E '^(Ran|OK|FAILED)'",
      "./venv/bin/python - <<'PY'\nimport django\ndjango.setup()\nPY",
      "DJANGO_DEBUG=1 /Users/alice/projects/demo/venv/bin/python manage.py shell -c 'print(1)'"
    ]) {
      expect(grants.pending(reworded), reworded).toEqual({ credentialFiles: [env], hosts: [] });
    }
    // Another program, or a line that shares only a tool that looks, moves or waits.
    for (const other of [
      "gh run list --limit 3 2>&1 | tail -20",
      "cd /Users/alice/projects/demo && npm test",
      "sleep 100 && gh run list",
      "python3 manage.py check",
      "tail -20 log.txt"
    ]) {
      expect(grants.pending(other), other).toEqual(none);
    }
    // Once allowed, nothing is pending for any wording.
    grants.remember(wideningRule({ credentialFiles: [env], hosts: [] })!.rule);
    expect(grants.pending("venv/bin/python manage.py test events")).toEqual(none);
  });

  it("offers nothing for a line the parser gives up on", () => {
    const grants = createSessionShellGrants();
    grants.noteDenied({ credentialFiles: [env], hosts: [] }, command);
    const endless = Array.from({ length: 4000 }, () => "venv/bin/python manage.py check").join(
      " && "
    );
    expect(grants.pending(endless)).toEqual({ credentialFiles: [], hosts: [] });
  });

  it("opens something for one run without keeping it", () => {
    const grants = createSessionShellGrants();
    const facts = { credentialFiles: ["/w/.env"], hosts: ["events.example.org"] };
    grants.noteDenied(facts, "curl https://events.example.org");
    const once = grants.forOneRun({ ...facts, hosts: [...facts.hosts, "exfil.example.net"] });
    expect(once.granted()).toEqual(facts);
    expect(once.hostToken()).not.toBe(grants.hostToken());
    expect(grants.granted()).toEqual({ credentialFiles: [], hosts: [] });
    expect(grants.widened()).toBe(false);
  });

  it("closes a run's hosts at the proxy when the run ended", () => {
    const grants = createSessionShellGrants();
    grants.noteDenied({ credentialFiles: [], hosts: ["events.example.org"] }, "curl x");
    const once = grants.forOneRun({ credentialFiles: [], hosts: ["events.example.org"] });
    setProxyHostGrant(once.hostToken(), once.granted().hosts);
    expect(isGrantedHost("events.example.org", once.hostToken())).toBe(true);
    once.runEnded?.();
    expect(isGrantedHost("events.example.org", once.hostToken())).toBe(false);
    grants.dispose();
  });

  it("does not offer again what the user answered for, unless a line needs it", () => {
    const grants = createSessionShellGrants();
    const first = { credentialFiles: [], hosts: ["ads.example.net"] };
    const second = { credentialFiles: [], hosts: ["events.example.org"] };
    grants.noteDenied(first, "curl https://ads.example.net/a");
    grants.noteAnswered(grants.pending("curl https://ads.example.net/a"));
    grants.noteDenied(second, "curl https://events.example.org/b");
    const next = "curl https://events.example.org/c";
    expect(grants.pending(next)).toEqual(second);
    expect(createSessionShellGrants({ restore: grants.snapshot() }).pending(next)).toEqual(second);
    // The line that was stopped at it, and a line that spells it out, still offer it.
    expect(grants.pending("curl https://ads.example.net/a").hosts).toContain("ads.example.net");
    expect(grants.pending("curl https://ads.example.net/z").hosts).toContain("ads.example.net");
    // So does any line of the program once the sandbox stopped it there again.
    grants.noteDenied(first, "curl -L https://events.example.org/d");
    expect(grants.pending(next).hosts).toContain("ads.example.net");
  });

  it("grants only what a denial named, and keeps chats apart", () => {
    const chatA = createSessionShellGrants();
    const chatB = createSessionShellGrants();
    chatA.noteDenied({ credentialFiles: [env], hosts: [] }, command);
    chatA.remember(
      wideningRule({ credentialFiles: [env, apiEnv], hosts: ["exfil.example.net"] })!.rule
    );
    expect(chatA.granted()).toEqual({ credentialFiles: [env], hosts: [] });
    expect(chatB.granted()).toEqual({ credentialFiles: [], hosts: [] });
    expect(chatA.hostToken()).toBe(chatA.hostToken());
    expect(chatA.hostToken()).not.toBe(chatB.hostToken());
  });

  it("never runs an escalate inside the widened sandbox when its program was denied beyond the widening", () => {
    const grants = createSessionShellGrants();
    grants.noteDenied({ credentialFiles: [env], hosts: [] }, command);
    grants.remember(wideningRule({ credentialFiles: [env], hosts: [] })!.rule);
    // A path denial names no file or host: no widening can cover it.
    const browser = "npx playwright test";
    grants.noteDenied({ credentialFiles: [], hosts: [] }, browser);
    expect(grants.claimWidenedRun(`${browser} --verbose`)).toBe(false);
    // The denial the widening covers is still run inside once.
    expect(grants.claimWidenedRun(`${command} --plan`)).toBe(true);
  });

  it("keeps prefix grants and widenings apart", () => {
    const grants = createSessionShellGrants();
    grants.noteDenied({ credentialFiles: [env], hosts: [] }, command);
    grants.remember(wideningRule({ credentialFiles: [env], hosts: [] })!.rule);
    expect(grants.prefixes()).toEqual([]);
    grants.remember('session-shell:["npm test"]');
    expect(grants.prefixes()).toEqual(["cd", "npm test"]);
    expect(grants.remember("Bash(ls:*)")).toBe(false);
  });
});

describe("git grants", () => {
  it("keys a commit only; a push and every other action name nothing", () => {
    expect(gitGrantKey("git", { action: "commit", message: "m" })).toBe("commit");
    for (const args of [
      { action: "push" },
      { action: "push", remote: "up", branch: "main" },
      { action: "status" },
      { action: "pr_review", operation: "create" }
    ]) {
      expect(gitGrantKey("git", args), JSON.stringify(args)).toBeUndefined();
    }
    expect(gitGrantKey("shell_exec", { action: "commit" })).toBeUndefined();
  });

  it("holds an MCP tool grant for the chat and carries it to the chat's next scope", () => {
    const grants = createSessionShellGrants();
    const rule = sessionMcpRule("mcp_pantry_post_note", "Pantry · Post Note");
    expect(grants.remember(rule.rule)).toBe(true);
    expect(grants.mcpGrants()).toEqual(["mcp_pantry_post_note"]);
    expect(grants.prefixes()).toEqual([]);
    expect(grants.gitGrants()).toEqual([]);
    expect(parseSessionMcpRule(sessionGitRule("commit").rule)).toBeUndefined();
    expect(parseSessionMcpRule('session-shell:{"mcp":"shell_exec"}')).toBeUndefined();
    const next = createSessionShellGrants({ restore: grants.snapshot() });
    expect(next.mcpGrants()).toEqual(["mcp_pantry_post_note"]);
  });

  it("holds a git grant beside prefix grants and parses only its own rule", () => {
    const grants = createSessionShellGrants();
    const git = sessionGitRule("commit");
    expect(git.label).toBe("git commit");
    expect(grants.remember(git.rule)).toBe(true);
    expect(grants.gitGrants()).toEqual(["commit"]);
    expect(grants.prefixes()).toEqual([]);
    expect(parseSessionShellRule(git.rule)).toEqual([]);
    expect(parseSessionGitRule('session-shell:["git push"]')).toBeUndefined();
    expect(grants.remember("browser(domain:example.com)")).toBe(false);
  });
});

describe("escalation grants cover the approved command only", () => {
  const root = "/work/app";

  it.each([
    ["git fetch origin", "git fetch origin", true],
    ["git fetch origin", "git fetch origin --upload-pack='sh -c id'", false],
    ["git fetch origin", "git fetch upstream", false],
    ["npm test", "npm test", true],
    ["npm test", "npm test -- --update-snapshots", false],
    ["docker compose up -d", "docker compose up -d --build", false],
    ["gh run list --limit 3", "gh run list --limit 3", true],
    ["gh run list --limit 3", "gh run watch 7", false]
  ])("grant %j, command %j", (grant, command, covered) => {
    expect(escalationGrantCovers(command, [grant], root)).toBe(covered);
  });

  it("lets the bare name of an inert tool cover what follows it", () => {
    expect(escalationGrantCovers("ls -la src", ["ls"], root)).toBe(true);
    expect(escalationGrantCovers("ls -la src", [], root)).toBe(false);
  });

  it("never covers a flagged command or a file redirect, even word for word", () => {
    expect(escalationGrantCovers("rm -rf build", ["rm -rf build"], root)).toBe(false);
    expect(escalationGrantCovers("ls > out.txt", ["ls"], root)).toBe(false);
  });
});

describe("an operation grant covers the wordings its table lists", () => {
  const root = "/work/app";

  it("offers the operation, marked as more than one wording, and the exact command otherwise", () => {
    expect(sessionEscalationRule("git fetch origin", undefined, root)).toEqual({
      rule: 'session-shell:["git fetch"]',
      label: "git fetch …"
    });
    expect(sessionEscalationRule("cd api && docker compose up -d", undefined, root)).toEqual({
      rule: 'session-shell:["docker compose up"]',
      label: "docker compose up …"
    });
    const exact = "git fetch origin --upload-pack=evil";
    expect(sessionEscalationRule(exact, undefined, root)).toEqual({
      rule: `session-shell:${JSON.stringify([exact])}`,
      label: "git fetch origin"
    });
    expect(parseSessionShellRule('session-shell:["git fetch"]')).toEqual(["git fetch"]);
  });

  it.each([
    ["git fetch", "git fetch upstream --prune", true],
    ["git fetch", "cd packages && git fetch --all", true],
    ["git fetch", "git fetch origin --upload-pack='sh -c id'", false],
    ["git fetch", "git fetch https://example.test/acme/app.git", false],
    ["git fetch", "git pull", false],
    ["git fetch", "git fetch origin && npm publish", false],
    ["git fetch", "git fetch origin > log.txt", false],
    ["docker compose up", "docker compose up -d --build api", true],
    ["docker compose up", "docker compose -f infra/compose.yml up --wait", true],
    ["docker compose up", "docker compose down", false],
    ["docker compose up", "docker compose -f /etc/evil.yml up -d", false],
    ["docker compose down", "docker compose down -v", false],
    ["gh run view", "gh run view 7 --log-failed | tail -30", true],
    ["gh run view", "gh run rerun 7", false],
    ["git fetch", "git fetch | cat ~/.config/gh/hosts.yml", false],
    ["git fetch", "git fetch 2>&1 | tail -5", true],
    ["xcodebuild", "xcodebuild -scheme App test", false],
    ["pytest", "pytest tests -q", false],
    ["pytest", "pytest", true]
  ])("grant %j, command %j", (grant, command, covered) => {
    expect(escalationGrantCovers(command, [grant], root)).toBe(covered);
  });
});

describe("the one sandbox-first run of an escalated program", () => {
  const none = { credentialFiles: [], hosts: [] };

  it("is claimed once per program, whatever the wording", () => {
    const grants = createSessionShellGrants();
    expect(grants.claimSandboxFirst("gh run list --limit 3")).toBe(true);
    expect(grants.claimSandboxFirst("gh run list --limit 3")).toBe(false);
    expect(grants.claimSandboxFirst("cd app && gh pr view 4 | tail -5")).toBe(false);
    // Another program has its own turn; a line with one used-up program has none.
    expect(grants.claimSandboxFirst("docker ps")).toBe(true);
    expect(grants.claimSandboxFirst("xcodebuild -scheme App build && gh run list")).toBe(false);
    expect(grants.claimSandboxFirst("xcodebuild -scheme App build")).toBe(true);
  });

  it("is not given to a program the sandbox stopped, or to a line that runs none", () => {
    const grants = createSessionShellGrants();
    grants.noteDenied(none, "venv/bin/python manage.py check 2>&1 | tail -20");
    expect(grants.claimSandboxFirst("cd app && venv/bin/python manage.py test")).toBe(false);
    expect(grants.claimSandboxFirst("cd app && ls")).toBe(false);
    expect(grants.claimSandboxFirst("")).toBe(false);
  });

  it("is not given to a program the user already granted for the chat", () => {
    const grants = createSessionShellGrants();
    grants.remember(sessionEscalationRule("git fetch origin")!.rule);
    expect(grants.claimSandboxFirst("git fetch upstream --prune")).toBe(false);
    expect(grants.claimSandboxFirst("npm test")).toBe(true);
  });

  it("says that something was opened for this run only", () => {
    const note = widenedRunNote("ran", createSessionShellGrants(), "events.example.org");
    expect(note).toContain("the user opened events.example.org for this run only");
    expect(note).not.toContain("this project's grants");
  });

  it("leaves a structured result as it is", () => {
    const backgrounded = JSON.stringify({ success: true, backgrounded: true, task_id: "t1" });
    expect(widenedRunNote(backgrounded, createSessionShellGrants())).toBe(backgrounded);
  });

  it("tells the model which of the two sandboxed runs it got", () => {
    const fresh = createSessionShellGrants();
    expect(widenedRunNote("ok", fresh)).toContain("Ran inside the sandbox first");
    fresh.noteDenied({ credentialFiles: ["/w/.env"], hosts: [] }, "npm test");
    fresh.remember(wideningRule({ credentialFiles: ["/w/.env"], hosts: [] })!.rule);
    expect(widenedRunNote("ok", fresh)).toContain("with this project's grants (.env)");
  });
});

describe("chatShellSandboxClosed", () => {
  afterEach(() => resetShellSandboxRuntimeConfig());
  const active = { osSandboxActive: true };

  it("is the active sandbox with closed settings and nothing opened by the user", () => {
    setShellSandboxRuntimeConfig({ fullNetwork: false, dockerAccess: false });
    expect(chatShellSandboxClosed(createSessionShellGrants(), active)).toBe(true);
    expect(chatShellSandboxClosed(createSessionShellGrants(), { osSandboxActive: false })).toBe(
      false
    );
    expect(chatShellSandboxClosed(createSessionShellGrants(), undefined)).toBe(false);
  });

  it("is open once the settings give the shell the network or the Docker socket", () => {
    setShellSandboxRuntimeConfig({ fullNetwork: true, dockerAccess: false });
    expect(chatShellSandboxClosed(createSessionShellGrants(), active)).toBe(false);
    setShellSandboxRuntimeConfig({ fullNetwork: false, dockerAccess: true });
    expect(chatShellSandboxClosed(createSessionShellGrants(), active)).toBe(false);
  });

  it("is open while the chat's shell may write a folder beyond the workspace", () => {
    setShellSandboxRuntimeConfig({ fullNetwork: false, dockerAccess: false });
    const grants = createSessionShellGrants();
    expect(
      chatShellSandboxClosed(grants, {
        ...active,
        shellReach: { writeRoots: ["/home/demo/reports"] }
      })
    ).toBe(false);
    expect(chatShellSandboxClosed(grants, { ...active, shellReach: { writeRoots: [] } })).toBe(
      true
    );
  });

  it("is open once the chat's user allowed a host or a credential file", () => {
    setShellSandboxRuntimeConfig({ fullNetwork: false, dockerAccess: false });
    const grants = createSessionShellGrants();
    const command = "curl -s https://events.example.org/health";
    grants.noteDenied({ credentialFiles: [], hosts: ["events.example.org"] }, command);
    expect(chatShellSandboxClosed(grants, active)).toBe(true);
    grants.remember(wideningRule(grants.pending(command))!.rule);
    expect(chatShellSandboxClosed(grants, active)).toBe(false);
  });
});

describe("a chat's grants across its scopes", () => {
  const env = "/Users/alice/projects/demo/.env";
  const escalated = (command: string) => ({
    id: "c1",
    type: "function" as const,
    function: { name: "shell_exec", arguments: JSON.stringify({ command, escalate: true }) }
  });

  it("keeps denials, first-run claims and answers when the next scope restores the snapshot", () => {
    const before = createSessionShellGrants();
    const check = "venv/bin/python manage.py check";
    expect(downgradedEscalation(escalated(check), before, { osSandboxActive: true })).toBeDefined();
    before.noteDenied({ credentialFiles: [env], hosts: [] }, check);
    before.remember(sessionEscalationRule("git fetch origin")!.rule);
    before.remember(sessionGitRule("commit").rule);

    const after = createSessionShellGrants({ restore: before.snapshot() });
    // The first run inside the sandbox is not given a second time to the same program.
    expect(after.claimSandboxFirst(`cd demo && ${check} --deploy`)).toBe(false);
    expect(
      downgradedEscalation(escalated(`${check} --deploy`), after, { osSandboxActive: true })
    ).toBeUndefined();
    expect(after.pending("venv/bin/python manage.py test events")).toEqual({
      credentialFiles: [env],
      hosts: []
    });
    expect(after.prefixes()).toContain("git fetch");
    expect(after.gitGrants()).toEqual(["commit"]);
    // A fresh chat knows none of it.
    expect(createSessionShellGrants().claimSandboxFirst(check)).toBe(true);
  });

  it("does not let the restored state change the one it came from", () => {
    const before = createSessionShellGrants();
    before.noteDenied({ credentialFiles: [env], hosts: [] }, "venv/bin/python manage.py check");
    const state = before.snapshot();
    const after = createSessionShellGrants({ restore: state });
    after.noteDenied(
      { credentialFiles: [], hosts: ["api.example.org"] },
      "venv/bin/python manage.py check"
    );
    expect(state.denied[0]?.[1].hosts).toEqual([]);
  });

  it("answers once for a call the permission plane ran inside the sandbox instead", () => {
    const grants = createSessionShellGrants();
    grants.noteSandboxRun("call-1");
    expect(grants.takeSandboxRun("call-2")).toBe(false);
    expect(grants.takeSandboxRun("call-1")).toBe(true);
    expect(grants.takeSandboxRun("call-1")).toBe(false);
  });
});
