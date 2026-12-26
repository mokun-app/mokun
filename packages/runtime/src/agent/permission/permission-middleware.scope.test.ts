import { describe, expect, it, vi } from "vitest";

import { parsePermissionRule } from "../../permissions/permission-rule-parse.js";
import { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import { DEFAULT_TOOL_RISK_MAP } from "../turn/tool-call/tool-risk-map.js";
import { createPermissionMiddleware } from "./permission-middleware.js";

function engineWith(rules: string[]): PermissionPolicyEngine {
  const engine = new PermissionPolicyEngine([]);
  engine.setSettingsRules(
    "/ws",
    rules.map((raw) => {
      const parsed = parsePermissionRule(raw, "deny", "user");
      if (!parsed) throw new Error(`rule did not parse: ${raw}`);
      return parsed;
    })
  );
  return engine;
}

async function run(
  rules: string[],
  tool: string,
  args: Record<string, unknown>,
  output = "RAN"
): Promise<{ out: string; asked: number }> {
  const ask = vi.fn(async () => false);
  const middleware = createPermissionMiddleware(
    engineWith(rules),
    { ask },
    DEFAULT_TOOL_RISK_MAP,
    undefined,
    undefined,
    undefined,
    "/ws",
    undefined,
    undefined,
    () => ({
      osSandboxActive: true,
      shellAutoApprove: true,
      allowedCommands: [],
      approvalMode: "full-auto"
    })
  )(async () => output)!;
  const out = await middleware({
    id: "1",
    type: "function",
    function: { name: tool, arguments: JSON.stringify(args) }
  });
  return { out: String(out), asked: ask.mock.calls.length };
}

describe("deny rules through the permission middleware", () => {
  it("lets a pathless search run and withholds the hits under a denied folder", async () => {
    const listing = [
      "src/a.ts:3: const k = 1",
      "secrets/key.txt:1: KEY=abc",
      "secrets/other.txt:4: KEY=def"
    ].join("\n");
    const { out } = await run(
      ["Read(secrets/**)"],
      "workspace_search",
      { pattern: "KEY" },
      listing
    );
    expect(out).toContain("src/a.ts:3");
    expect(out).not.toContain("KEY=abc");
    expect(out).not.toContain("KEY=def");
    expect(out).toContain("2 results under denied paths were withheld");
  });

  it("filters a JSON search result too", async () => {
    const listing = JSON.stringify({
      results: [
        { file: "secrets/key.txt", line: 1, text: "KEY=abc" },
        { file: "src/a.ts", line: 2, text: "ok" }
      ]
    });
    const { out } = await run(
      ["Read(**/.env)", "Read(secrets/**)"],
      "search_project_knowledge",
      { query: "KEY" },
      listing
    );
    expect(out).not.toContain("KEY=abc");
    expect(out).toContain("src/a.ts");
  });

  it("leaves a search with nothing denied in it untouched", async () => {
    const { out } = await run(
      ["Read(secrets/**)"],
      "workspace_search",
      { pattern: "x" },
      "src/a.ts:1: x"
    );
    expect(out).toBe("src/a.ts:1: x");
  });

  it("denies moving or deleting a folder above a ruled one, even in full-auto", async () => {
    const rules = ["Edit(.github/workflows/**)"];
    expect((await run(rules, "workspace_move", { from: ".github", to: "zz" })).out).toMatch(
      /permission denied/
    );
    expect(
      (await run(rules, "workspace_delete", { path: ".github", recursive: true })).out
    ).toMatch(/permission denied/);
  });

  it("denies a collect-mode fetch into a locked folder and a skill file copied there", async () => {
    const fetched = await run(["Edit(locked/**)"], "web_fetch", {
      url: "https://example.com",
      mode: "collect",
      path: "locked/o"
    });
    expect(fetched.out).toMatch(/permission denied/);
    const copied = await run(["Edit(locked/**)"], "read_skill_file", {
      skill: "s",
      path: "x",
      to: "locked/y"
    });
    expect(copied.out).toMatch(/permission denied/);
  });

  it("denies the git frontdoor under a Bash(git push:*) rule", async () => {
    const pushed = await run(["Bash(git push:*)"], "git", { action: "push", force: true });
    expect(pushed.out).toMatch(/permission denied.*Bash\(git push:\*\)/);
    expect((await run(["Bash(git push:*)"], "git", { action: "status" }, "clean")).out).toBe(
      "clean"
    );
  });

  it("denies a blanket workspace_revert under an Edit rule", async () => {
    const reverted = await run(["Edit(locked/**)"], "workspace_revert", {
      scope: "current_submit",
      cause: "undo"
    });
    expect(reverted.out).toMatch(/permission denied/);
  });
});
