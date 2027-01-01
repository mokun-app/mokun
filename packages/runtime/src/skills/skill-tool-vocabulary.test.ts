import { describe, expect, it } from "vitest";
import {
  buildSkillToolVocabularyCard,
  detectSkillHostDialect,
  rewriteForeignMcpToolNames,
  skillNeedsHostDialectCard,
  skillTextNamesClaudeTools
} from "./skill-tool-vocabulary.js";
import {
  extractDeclaredMcpServerId,
  matchDeclaredMcpServersToPool,
  normalizeDeclaredToolName,
  skillDeclaredToolMatches
} from "./skill-tool-vocabulary-declared.js";
import {
  rewriteInboundToolCallJson,
  rewriteInboundToolCalls
} from "./skill-tool-vocabulary-rewrite.js";

describe("skill-tool-vocabulary", () => {
  it("detects Claude tool vocabulary only on two or more distinct names", () => {
    expect(skillTextNamesClaudeTools("Use the Write tool, then run Bash to build.")).toBe(true);
    // "Read"/"Task" are ordinary words — one capitalised hit is not evidence.
    expect(skillTextNamesClaudeTools("Read the section below before starting.")).toBe(false);
    expect(skillTextNamesClaudeTools("First task: open the file and read it.")).toBe(false);
    expect(skillTextNamesClaudeTools("")).toBe(false);
  });

  it("treats str_replace as evidence on its own", () => {
    expect(skillTextNamesClaudeTools("Call str_replace on the heading.")).toBe(true);
  });

  it("translates declared tool names into Mokun spelling", () => {
    expect(normalizeDeclaredToolName("Bash")).toBe("shell_exec");
    expect(normalizeDeclaredToolName("WebSearch")).toBe("web_search");
    expect(normalizeDeclaredToolName("AskUserQuestion")).toBe("request_user_input");
    expect(normalizeDeclaredToolName("str_replace")).toBe("workspace_replace");
    expect(normalizeDeclaredToolName("Edit")).toBe("workspace_replace");
    expect(normalizeDeclaredToolName("MultiEdit")).toBe("workspace_replace");
    expect(normalizeDeclaredToolName("mcp__penpot__execute_code")).toBe("mcp_penpot_execute_code");
    expect(normalizeDeclaredToolName("browser_navigate")).toBe("workspace_browser_verify");
    // Argument matchers from `allowed-tools: Bash(git:*)`.
    expect(normalizeDeclaredToolName("Bash(git:*)")).toBe("shell_exec");
    // Native and unknown names pass through untouched.
    expect(normalizeDeclaredToolName("workspace_read")).toBe("workspace_read");
    expect(normalizeDeclaredToolName("mcp_jira_search")).toBe("mcp_jira_search");
  });

  it("rewrites Copilot and Claude-plugin MCP spellings", () => {
    expect(rewriteForeignMcpToolNames("Call mcp__penpot__execute_code then stop.")).toBe(
      "Call mcp_penpot_execute_code then stop."
    );
    expect(rewriteForeignMcpToolNames("mcp__plugin_asana_asana__asana_create_task")).toBe(
      "mcp_asana-asana_asana_create_task"
    );
    expect(rewriteForeignMcpToolNames("no mcp here")).toBe("no mcp here");
  });

  it("extracts MCP server ids from declared names", () => {
    expect(extractDeclaredMcpServerId("mcp__penpot__execute_code")).toBe("penpot");
    expect(extractDeclaredMcpServerId("mcp__plugin_asana_asana__asana_create_task")).toBe(
      "asana-asana"
    );
    expect(extractDeclaredMcpServerId("mcp__plugin_kit_db_main")).toBe("kit-db-main");
    expect(extractDeclaredMcpServerId("mcp__penpot")).toBe("penpot");
    expect(extractDeclaredMcpServerId("mcp_linear_search")).toBe("linear");
    expect(extractDeclaredMcpServerId("Bash")).toBeNull();
  });

  it("matches skill-declared MCP names onto the live pool", () => {
    const pool = ["playwright", "penpot", "microsoft-learn", "chrome-devtools"];
    expect(
      matchDeclaredMcpServersToPool(
        ["Playwright", "mcp__penpot", "Microsoft Learn MCP Server", "missing"],
        pool
      )
    ).toEqual(["playwright", "penpot", "microsoft-learn"]);
    expect(matchDeclaredMcpServersToPool(["chrome_devtools"], pool)).toEqual(["chrome-devtools"]);
  });

  it("detects host dialects for the injected card", () => {
    expect(
      detectSkillHostDialect({
        content: "Use mcp__penpot__execute_code after Read and Write."
      })
    ).toMatchObject({ claudeTools: true, mcpDialect: true });
    expect(
      detectSkillHostDialect({
        content: "Call browser_navigate then browser_snapshot via Playwright MCP."
      }).playwrightMcp
    ).toBe(true);
    expect(
      detectSkillHostDialect({ content: "Scripts use openpyxl and pptxgenjs. Do not pip install." })
        .officeRuntime
    ).toBe(true);
    expect(
      detectSkillHostDialect({
        id: "smithery-ai-cli",
        name: "Smithery CLI",
        content: "Run smithery mcp add github"
      }).smitheryCli
    ).toBe(true);
    expect(
      skillNeedsHostDialectCard(detectSkillHostDialect({ content: "Just design tokens." }))
    ).toBe(false);
  });

  it("builds a card that names both sides of every mapping", () => {
    const card = buildSkillToolVocabularyCard();
    expect(card).toContain("`Write`→`workspace_create`");
    expect(card).toContain("`Edit`→`workspace_replace`");
    expect(card).toContain("`Bash`→`shell_exec`");
    expect(card).toContain("`Grep`→`workspace_search`");
    expect(card).toContain("`str_replace`→`workspace_replace`");
    // Stable across calls — it rides the KV-cached prefix.
    expect(buildSkillToolVocabularyCard()).toBe(card);
  });

  it("renders the card per surface: code names frontdoors, chat names its own tools", () => {
    const all = {
      claudeTools: true,
      mcpDialect: true,
      playwrightMcp: true,
      officeRuntime: true,
      smitheryCli: true
    };
    const code = buildSkillToolVocabularyCard(all, "code");
    expect(code).toContain("`TodoWrite`→`update_todo_list`");
    expect(code).not.toContain("enable_tool_group");
    expect(code).not.toContain("create_document");
    expect(code).toContain("enable_mcp_server");

    const chat = buildSkillToolVocabularyCard(all, "chat");
    expect(chat).toContain("`TodoWrite`→`update_todo_list`");
    expect(chat).not.toContain("enable_tool_group");
    expect(chat).toContain("create_document");
  });

  it("omits unrelated dialect sections from the card", () => {
    const mcpOnly = buildSkillToolVocabularyCard({
      claudeTools: false,
      mcpDialect: true,
      playwrightMcp: false,
      officeRuntime: false,
      smitheryCli: false
    });
    expect(mcpOnly).toContain("`mcp__server__tool`→`mcp_server_tool`");
    expect(mcpOnly).not.toContain("`Write`→`workspace_create`");
    expect(mcpOnly).not.toContain("Smithery CLI");

    const smithery = buildSkillToolVocabularyCard({
      claudeTools: false,
      mcpDialect: false,
      playwrightMcp: false,
      officeRuntime: false,
      smitheryCli: true
    });
    expect(smithery).toContain("Smithery CLI is a parallel MCP installer");
    expect(smithery).not.toContain("`Write`→");
  });

  it("rewrites live Claude/MCP/Playwright calls onto Mokun names and args", () => {
    const read = rewriteInboundToolCallJson(
      "Read",
      JSON.stringify({ file_path: "src/a.ts", offset: 1 })
    );
    expect(read.name).toBe("workspace_read");
    expect(read.rewrittenFrom).toBe("Read");
    expect(JSON.parse(read.arguments)).toEqual({ path: "src/a.ts", offset: 1 });

    const edit = rewriteInboundToolCallJson(
      "Edit",
      JSON.stringify({ file_path: "a.ts", old_string: "x", new_string: "y" })
    );
    expect(edit.name).toBe("workspace_replace");
    expect(JSON.parse(edit.arguments)).toMatchObject({
      path: "a.ts",
      old_string: "x",
      new_string: "y"
    });

    const grep = rewriteInboundToolCallJson(
      "Grep",
      JSON.stringify({ pattern: "TODO", path: "src" })
    );
    expect(grep.name).toBe("workspace_search");
    expect(JSON.parse(grep.arguments)).toMatchObject({ query: "TODO", path: "src" });

    const mcp = rewriteInboundToolCallJson("mcp__penpot__execute_code", '{"code":"1"}');
    expect(mcp.name).toBe("mcp_penpot_execute_code");

    const pw = rewriteInboundToolCallJson("browser_navigate", JSON.stringify({ url: "http://x" }));
    expect(pw.name).toBe("workspace_browser_verify");
    expect(JSON.parse(pw.arguments)).toMatchObject({ url: "http://x" });

    const already = rewriteInboundToolCallJson(
      "workspace_read",
      JSON.stringify({ file_path: "b.ts" })
    );
    expect(already.name).toBe("workspace_read");
    expect(JSON.parse(already.arguments)).toEqual({ path: "b.ts" });

    const calls = rewriteInboundToolCalls([
      {
        id: "1",
        type: "function" as const,
        function: { name: "Bash", arguments: '{"command":"ls"}' }
      }
    ]);
    expect(calls[0]?.function.name).toBe("shell_exec");
  });

  it("rewrites legacy calls onto offered code frontdoors without narrowing arguments", () => {
    const offered = [
      "update_todo_list",
      "workplan",
      "shell_task",
      "git",
      "workspace_read",
      "web_fetch"
    ];
    const todo = rewriteInboundToolCallJson(
      "TodoWrite",
      JSON.stringify({ todos: [{ content: "verify", status: "pending" }], merge: true }),
      { availableToolNames: offered }
    );
    expect(todo.name).toBe("update_todo_list");
    expect(JSON.parse(todo.arguments)).toMatchObject({ merge: true });

    const read = rewriteInboundToolCallJson(
      "workspace_read_skeleton",
      JSON.stringify({ paths: ["src/a.ts", "src/b.ts"] }),
      { availableToolNames: offered }
    );
    expect(read.name).toBe("workspace_read");
    expect(JSON.parse(read.arguments)).toMatchObject({
      paths: ["src/a.ts", "src/b.ts"],
      view: "skeleton"
    });

    const wait = rewriteInboundToolCallJson(
      "shell_wait",
      JSON.stringify({ task_id: "task-1", timeout_ms: 10 }),
      { availableToolNames: offered }
    );
    expect(wait.name).toBe("shell_task");
    expect(JSON.parse(wait.arguments)).toMatchObject({ action: "wait", task_id: "task-1" });

    const review = rewriteInboundToolCallJson(
      "git_pr_review",
      JSON.stringify({ action: "checks", pr: "7" }),
      { availableToolNames: offered }
    );
    expect(review.name).toBe("git");
    expect(JSON.parse(review.arguments)).toMatchObject({
      action: "pr_review",
      operation: "checks",
      pr: "7"
    });

    const glob = rewriteInboundToolCallJson(
      "Glob",
      JSON.stringify({ glob: "src/**/*.ts", path: "packages" }),
      { availableToolNames: ["workspace_ls"] }
    );
    expect(glob.name).toBe("workspace_ls");
    expect(JSON.parse(glob.arguments)).toMatchObject({ pattern: "src/**/*.ts", path: "packages" });

    const smoke = rewriteInboundToolCallJson(
      "workspace_web_smoke",
      JSON.stringify({ html_path: "site/index.html" }),
      { availableToolNames: ["workspace_browser_verify"] }
    );
    expect(smoke.name).toBe("workspace_browser_verify");
    expect(JSON.parse(smoke.arguments)).toMatchObject({ html_path: "site/index.html" });
  });

  it("preserves a complete ApplyPatch payload for the deterministic patch frontdoor", () => {
    const patch = [
      "*** Begin Patch",
      "*** Add File: a.txt",
      "+a",
      "*** Delete File: b.txt",
      "*** End Patch"
    ].join("\n");
    const rewritten = rewriteInboundToolCallJson("ApplyPatch", JSON.stringify({ patch }));
    expect(rewritten.name).toBe("workspace_replace");
    expect(JSON.parse(rewritten.arguments)).toEqual({ patch });
  });

  it("never renames a targeted edit into a whole-file create", () => {
    const fragment = "const a = 1;\n".repeat(12);
    const edit = rewriteInboundToolCallJson(
      "Edit",
      JSON.stringify({ file_path: "a.ts", old_string: "x", new_string: fragment })
    );
    expect(edit.name).toBe("workspace_replace");
    const args = JSON.parse(edit.arguments);
    expect(args).toMatchObject({ path: "a.ts", old_string: "x", new_string: fragment });
    expect(args.content).toBeUndefined();
    const direct = rewriteInboundToolCallJson(
      "workspace_edit_anchored",
      JSON.stringify({ files: [] })
    );
    expect(direct.name).toBe("workspace_edit_anchored");
  });

  it("rewrites every ApplyPatch operation onto the lossless patch frontdoor", () => {
    const add = rewriteInboundToolCallJson(
      "ApplyPatch",
      JSON.stringify({
        input: "*** Begin Patch\n*** Add File: src/new.ts\n+export const x = 1;\n*** End Patch"
      })
    );
    expect(add.name).toBe("workspace_replace");
    expect(JSON.parse(add.arguments).patch).toContain("*** Add File: src/new.ts");

    const update = rewriteInboundToolCallJson(
      "apply_patch",
      JSON.stringify({
        input: "*** Begin Patch\n*** Update File: a.ts\n@@\n-old\n+new\n*** End Patch"
      })
    );
    expect(update.name).toBe("workspace_replace");
    expect(JSON.parse(update.arguments).patch).toContain("*** Update File: a.ts");

    const wholeUpdate = rewriteInboundToolCallJson(
      "ApplyPatch",
      JSON.stringify({
        input: "*** Begin Patch\n*** Update File: a.ts\n@@\n-old\n+new\n*** End Patch"
      })
    );
    expect(wholeUpdate.name).toBe("workspace_replace");
    expect(JSON.parse(wholeUpdate.arguments).patch).toContain("*** Update File: a.ts");

    const del = rewriteInboundToolCallJson(
      "ApplyPatch",
      JSON.stringify({ input: "*** Begin Patch\n*** Delete File: src/gone.ts\n*** End Patch" })
    );
    expect(del.name).toBe("workspace_replace");
    expect(JSON.parse(del.arguments).patch).toContain("*** Delete File: src/gone.ts");
  });

  it("aliases Playwright MCP args onto workspace_browser_verify", () => {
    const click = rewriteInboundToolCallJson(
      "browser_click",
      JSON.stringify({ element: "#go", ref: "e12" })
    );
    expect(click.name).toBe("workspace_browser_verify");
    expect(JSON.parse(click.arguments)).toMatchObject({ click: [{ selector: "#go" }] });

    const type = rewriteInboundToolCallJson(
      "browser_fill",
      JSON.stringify({ selector: "input", text: "hi" })
    );
    expect(JSON.parse(type.arguments)).toMatchObject({
      fill: [{ selector: "input", text: "hi" }]
    });

    const snap = rewriteInboundToolCallJson("browser_snapshot", "{}");
    expect(JSON.parse(snap.arguments)).toMatchObject({ mode: "inspect" });
  });
});

describe("declared-only Claude tool aliases", () => {
  it("resolves declaration-only Claude names onto real Mokun tools", () => {
    expect(normalizeDeclaredToolName("BashOutput")).toBe("shell_read");
    expect(normalizeDeclaredToolName("KillShell")).toBe("shell_kill");
    expect(normalizeDeclaredToolName("TaskStop")).toBe("shell_kill");
    expect(normalizeDeclaredToolName("Agent")).toBe("spawn_subagent");
    expect(normalizeDeclaredToolName("Skill")).toBe("load_skill");
    expect(normalizeDeclaredToolName("SlashCommand")).toBe("load_skill");
    // No Mokun equivalent: pass through (a declaration of a tool that cannot be called).
    expect(normalizeDeclaredToolName("NotebookEdit")).toBe("NotebookEdit");
    expect(normalizeDeclaredToolName("ExitPlanMode")).toBe("ExitPlanMode");
  });

  it("matches legacy names and frontdoors in both directions", () => {
    expect(skillDeclaredToolMatches("TodoWrite", "update_todo_list")).toBe(true);
    expect(skillDeclaredToolMatches("update_todo_list", "TodoWrite")).toBe(true);
    expect(skillDeclaredToolMatches("project_map", "workplan")).toBe(true);
    expect(skillDeclaredToolMatches("project_map", "update_todo_list")).toBe(false);
    expect(skillDeclaredToolMatches("", "workplan")).toBe(false);
  });
});

describe("extractDeclaredMcpServerId on adversarial values", () => {
  it("drops a trailing call and handles ~100 KB of open parentheses", () => {
    expect(extractDeclaredMcpServerId("mcp__penpot__execute_code(a, b)")).toBe("penpot");
    expect(extractDeclaredMcpServerId("mcp__penpot__x\n(foo)")).toBe("penpot");
    expect(extractDeclaredMcpServerId(`Read ${"(".repeat(100_000)}`)).toBeNull();
    expect(extractDeclaredMcpServerId(`mcp__a__b ${"(".repeat(100_000)}`)).toBe("a");
  });
});
