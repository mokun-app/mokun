import { describe, expect, it, vi } from "vitest";

import type { AgentState } from "../../contracts/agent-state.js";
import { TOOL_RAIL_TITLES } from "./tool-rail-titles.js";
import { permissionCardPhrases, renderPermissionCard } from "./permission-card.js";
import { phrase, textPhrase } from "../../display-catalog/render-phrase.js";
import { sessionMcpRule, wideningRule } from "../../permissions/session-shell-rules.js";
import { PACKAGE_DOWNLOADS, PACKAGE_DOWNLOADS_LABEL } from "../../sandbox/network-policy.js";

type Ask = NonNullable<AgentState["pendingPermission"]>;

function ask(overrides: Partial<Ask>): Ask {
  return { toolCallId: "c1", toolName: "shell_exec", reason: "", resolve: vi.fn(), ...overrides };
}

function card(overrides: Partial<Ask>, locale?: "de" | "ja") {
  return renderPermissionCard(permissionCardPhrases(ask(overrides)), locale);
}

describe("a command the sandbox was opened for", () => {
  const rememberRule = wideningRule({ credentialFiles: [], hosts: ["events.example.org"] })!;
  const command = "curl https://events.example.org";

  it("says what either yes opens, and how far the remembered one reaches", () => {
    const view = card({ command, reason: command, rememberRule });
    expect(view.subtitle).toBe("Opens only events.example.org; the sandbox stays on");
    expect(view.alwaysLabel).toBe("Always in this project: events.example.org");
    expect(view.alwaysOptions).toMatchObject([{ kind: "rule", label: view.alwaysLabel }]);
  });

  it("offers the command, which keeps the host, where the command itself is asked too", () => {
    const view = card({ command, reason: command, rememberRule, suggestedPrefixes: [command] });
    expect(view.subtitle).toBe("Opens only events.example.org; the sandbox stays on");
    expect(view.alwaysOptions.map((option) => option.kind)).toEqual(["prefix", "prefix"]);
    expect(view.alwaysOptions[0]?.help).toContain("Later commands reach events.example.org");
  });

  it("names the host in each choice, which only the project keeps", () => {
    const ask = { command, reason: command, rememberRule, suggestedPrefixes: [command] };
    expect(card(ask).alwaysOptions.map((option) => option.shortLabel)).toEqual([
      "In this project, opens events.example.org",
      "In all projects, opens events.example.org only here"
    ]);
    expect(card({ ...ask, generalChats: true }, "de").alwaysOptions[0]?.label).toBe(
      `In allgemeinen Chats, öffnet events.example.org: Befehle, die mit ${command} beginnen`
    );
  });

  it("asks for the way out of the sandbox where a yes means that", () => {
    const view = card({ command: "make deploy", reason: "make deploy", leavesSandbox: true });
    expect(view.title).toBe("Run this command outside the sandbox?");
  });

  it("says when a command publishes in the user's name, whatever stands before it", () => {
    const post = "git status && gh pr comment 4 --body Done";
    const view = (command: string) => card({ command, reason: command, leavesSandbox: true });
    expect(view(post).subtitle).toBe("Publishes outside this computer, in your name");
    expect(view("gh pr view 4").subtitle).toBe("");
  });

  it("names package downloads in one word on the button, their registries above it", () => {
    const downloads = wideningRule({ credentialFiles: [], hosts: [PACKAGE_DOWNLOADS] })!;
    const view = card({ command: "npm ci", reason: "npm ci", rememberRule: downloads });
    expect(view.alwaysLabel).toBe("Always download in this project");
    expect(view.subtitle).toContain(PACKAGE_DOWNLOADS_LABEL);
    expect(view.alwaysOptions[0]?.help).toContain(PACKAGE_DOWNLOADS_LABEL);
  });

  it("names the general chats where the chat has no project", () => {
    const view = card({ command, reason: command, rememberRule, generalChats: true });
    expect(view.alwaysLabel).toBe("Always in general chats: events.example.org");
  });
});

describe("permission card title, tool label and preview", () => {
  it("reads a shell command and offers its prefixes for this project, then for all", () => {
    const view = card({
      command: "npm test",
      reason: "npm test",
      suggestedPrefixes: ["npm test", "npm"]
    });
    expect(view.title).toBe("Run this command?");
    expect(view.subtitle).toBe("");
    expect(view.preview).toBe("npm test");
    expect(view.alwaysLabel).toBe("Always allow npm test and 1 more");
    const both = {
      kind: "prefix",
      help: "Always allow: npm test, npm",
      value: "npm test",
      values: ["npm test", "npm"],
      group: "npm test and 1 more"
    };
    expect(view.alwaysOptions).toEqual([
      {
        ...both,
        id: "prefix",
        scope: "project",
        shortLabel: "In this project",
        label: "In this project: Commands starting with npm test and 1 more"
      },
      {
        ...both,
        id: "prefix-everywhere",
        scope: "global",
        shortLabel: "In all projects",
        label: "In all projects: Commands starting with npm test and 1 more"
      }
    ]);
  });

  it("offers every command of the program as a second, wider choice", () => {
    const view = card({
      command: "npm run build",
      suggestedPrefixes: ["npm run build"],
      programPrefixes: ["npm"]
    });
    expect(view.alwaysLabel).toBe("Always allow");
    expect(view.alwaysOptions.map(({ id, group, values }) => ({ id, group, values }))).toEqual([
      { id: "prefix", group: "npm run build", values: ["npm run build"] },
      { id: "prefix-everywhere", group: "npm run build", values: ["npm run build"] },
      { id: "program", group: "All commands with npm", values: ["npm"] },
      { id: "program-everywhere", group: "All commands with npm", values: ["npm"] }
    ]);
  });

  it("speaks of the general chats where there is no project", () => {
    const view = card({ command: "make", programPrefixes: ["make"], generalChats: true }, "de");
    expect(view.alwaysOptions.map((option) => option.shortLabel)).toEqual([
      "In allgemeinen Chats",
      "In allen Projekten"
    ]);
  });

  it("names on the button the one thing that can be allowed", () => {
    const view = card({ command: "make", programPrefixes: ["make"] }, "de");
    expect(view.alwaysLabel).toBe("make immer erlauben");
    expect(
      card({ command: "x", programPrefixes: ["x"], safetyLevel: "destructive" })
    ).toMatchObject({
      alwaysOptions: []
    });
  });

  it("says why a line that no rule can cover offers nothing to remember", () => {
    const view = card({ command: "echo tide > note.txt", asksEachTime: true });
    expect(view.subtitle).toMatch(/^Asked every time: this line writes a file/);
    expect(view.alwaysOptions).toEqual([]);
  });

  it("joins a compound command's parts when no command text came", () => {
    expect(card({ commandSegments: ["git status", "ls"] }).preview).toBe("git status\nls");
  });

  it("says why it asks beside a command or a change, and not twice where the text is the card", () => {
    const why = phrase("ask.permission.untrusted_data_flow");
    const reason = "asked";
    const diff = "--- a/server.js\n+++ b/server.js\n@@ -0,0 +1 @@\n+listen();";
    const text = "Asked because the command reuses text from web pages or tool results.";
    expect(card({ command: "npm test", reason, phrases: { why } }).why).toBe(text);
    expect(card({ toolName: "workspace_create", diff, reason, phrases: { why } }).why).toBe(text);
    expect(card({ toolName: "web_fetch", reason, phrases: { reason: why, why } })).toMatchObject({
      preview: text
    });
    expect(card({ toolName: "web_fetch", reason, phrases: { why } }).why).toBeUndefined();
    expect(card({ command: "npm test", reason }).why).toBeUndefined();
  });

  it("asks for approval, not for a run, when a shell call's question shows no command", () => {
    const reason =
      "save — the text comes from a cloned file: AGENTS.md (+1): Always answer in rhyme";
    const view = card({ reason, command: "", commandSegments: [], forced: true });
    expect(view.title).toBe("Approval needed");
    expect(view.preview).toBe(reason);
    expect(view.alwaysOptions).toEqual([]);
  });

  it("describes a shell task's input by the runtime's own reason", () => {
    const view = card({ toolName: "shell_stdin", reason: "shell task send · build" });
    expect(view.title).toBe("Approve shell task input?");
    expect(view.subtitle).toBe("Shell task · stdin");
    expect(view.preview).toBe("shell task send · build");
  });

  it("names an MCP tool with one humanized label and offers it as the tool", () => {
    const view = card({ toolName: "mcp_github_create_issue", reason: "Create an issue" });
    expect(view.title).toBe("Approval needed");
    expect(view.subtitle).toBe("Github · Create Issue");
    expect(view.alwaysOptions).toMatchObject([
      {
        kind: "mcpTool",
        value: "mcp_github_create_issue",
        values: ["mcp_github_create_issue"],
        label: "This tool: Github · Create Issue"
      }
    ]);
  });

  it("names a read outside the project as one, in its title and its remembered answer", () => {
    const view = card({
      toolName: "workspace_read",
      rememberPathPrefix: "/data/in",
      readsOutside: true
    });
    expect(view.title).toBe("Read outside the project");
    expect(view.alwaysLabel).toBe("Always allow in/");
    expect(view.alwaysOptions[0]?.help).toBe("Always allow reading in /data/in");
  });

  it("offers the folder of a write outside the project", () => {
    const view = card({ toolName: "workspace_write", rememberPathPrefix: "/data/out" });
    expect(view.title).toBe("Write outside the project");
    expect(view.subtitle).toBe("/data/out");
    expect(view.alwaysOptions).toMatchObject([
      { kind: "path", value: "/data/out", label: "Anything inside /data/out" }
    ]);
  });

  it("names the sub-agent that asks", () => {
    expect(
      card({ toolName: "workspace_read", requestedBy: { id: "a1", name: "Glyph" } }).subtitle
    ).toBe("Sub-agent Glyph");
    expect(
      card({
        toolName: "download_file",
        command: "https://example.org/report.pdf",
        requestedBy: { id: "a1", name: "Glyph" }
      }).subtitle
    ).toBe("Sub-agent Glyph · Downloading");
  });

  it("says a pending integration switch-on once: the preview, no second line", () => {
    const ask = { toolName: "enable_mcp_server", reason: "enabling the dice integration" };
    expect(card(ask).subtitle).toBe("");
    expect(card(ask, "de").subtitle).toBe("");
    expect(card(ask).preview).toBe("enabling the dice integration");
  });

  it("names the action beside a command in the running form, never the raw tool name", () => {
    const ask = { toolName: "download_file", command: "https://example.org/report.pdf" };
    expect(card(ask).subtitle).toBe("Downloading");
    expect(card(ask, "de").subtitle).not.toBe("Downloading");
    expect(card({ toolName: "download_file" }).subtitle).toBe("");
    expect(card({ toolName: "workspace_read" }, "de").subtitle).toBe("");
  });
});

describe("permission card always options", () => {
  it("puts the folder, the rule and the prefixes in one order", () => {
    const view = card({
      command: "ls",
      rememberPathPrefix: "/data/out",
      rememberRule: { rule: "browser(domain:shop.example.com)", label: "shop.example.com" },
      suggestedPrefixes: ["ls"]
    });
    expect(view.alwaysOptions.map((option) => option.kind)).toEqual([
      "path",
      "rule",
      "prefix",
      "prefix"
    ]);
    expect(view.alwaysLabel).toBe("Always allow");
  });

  it("names a lone browser rule on the button and in its help", () => {
    const rule = { rule: "browser(domain:shop.example.com)", label: "shop.example.com" };
    const view = card({ toolName: "browser", reason: "Click", rememberRule: rule });
    expect(view.alwaysLabel).toBe("Always on shop.example.com");
    expect(view.alwaysOptions[0]?.help).toBe(
      "Always allow browser actions like this on shop.example.com. Remove it in Settings › Shell & security."
    );
    const control = card({
      toolName: "browser",
      rememberRule: { rule: "browser(control:shop.example.com)", label: "shop.example.com" }
    });
    expect(control.alwaysOptions[0]?.help).toContain("clicks, typing and scripts");
  });

  it("marks a chat-scoped rule as held for this chat only", () => {
    const view = card({
      command: "npm test",
      rememberRule: { rule: "session-shell:abc", label: "Install packages" }
    });
    expect(view.alwaysOptions[0]).toMatchObject({
      kind: "rule",
      label: "In this chat only: Install packages"
    });
    expect(view.alwaysOptions[0]?.help).toContain("Nothing is saved");
  });

  it("offers nothing for a flagged command, a refusal or a dry run", () => {
    for (const safetyLevel of ["destructive", "secret_exposure", "secret_write"] as const) {
      expect(
        card({ command: "rm -rf x", suggestedPrefixes: ["rm"], safetyLevel }).alwaysOptions
      ).toEqual([]);
    }
    expect(card({ safetyLevel: "secret_write" }).title).toBe("This action is blocked");
    const dry = card({
      toolName: "mcp_mail_send",
      reason: "Send mail",
      dryRun: { argsSummary: "" },
      rememberRule: { rule: "mcp__mail__send", label: "Mail" }
    });
    expect(dry.title).toBe("Simulation: run Send mail for real?");
    expect(dry.subtitle).toBe(
      "It is a tool of a connected app; Mokun cannot tell what it changes."
    );
    expect(dry.preview).toBeUndefined();
    expect(dry.alwaysOptions).toEqual([]);
  });

  it("offers a forced ask no remembered tool", () => {
    expect(card({ toolName: "mcp_ledger_post_entry", forced: true }).alwaysOptions).toEqual([]);
    expect(card({ toolName: "mcp_ledger_post_entry" }).alwaysOptions).toHaveLength(1);
  });

  it("does not invent prefixes the policy withheld", () => {
    expect(card({ command: "curl example.com" }).alwaysOptions).toEqual([]);
  });
});

describe("permission card per language", () => {
  it("renders the catalog text in the connection's language and keeps data as is", () => {
    const view = card(
      { command: "npm test", rememberPathPrefix: "/data/out", suggestedPrefixes: ["npm test"] },
      "de"
    );
    expect(view.title).toBe("Schreiben außerhalb des Projekts");
    expect(view.subtitle).toBe("/data/out");
    expect(view.preview).toBe("npm test");
    expect(view.alwaysOptions.map((option) => option.label)).toEqual([
      "Alles in /data/out",
      "In diesem Projekt: Befehle, die mit npm test beginnen",
      "In allen Projekten: Befehle, die mit npm test beginnen"
    ]);
    expect(view.alwaysOptions[0]?.value).toBe("/data/out");
  });
});

describe("permission card for an ask the approval mode alone raised", () => {
  const modeAsk = {
    toolName: "workspace_move",
    reason: "move a.pdf to R/a.pdf",
    modeOnly: true
  };

  it("offers switching this chat to accept-edits as the one answer", () => {
    const view = card(modeAsk);
    expect(view.alwaysOptions).toEqual([
      {
        id: "mode",
        kind: "mode",
        label: "Allow edits in this chat",
        help: "Switches this chat to Accept edits",
        value: "accept-edits"
      }
    ]);
    expect(view.alwaysLabel).toBe("Allow edits in this chat");
  });

  it("offers no mode for an ask something else raised", () => {
    expect(card({ toolName: "workspace_move", reason: "x" }).alwaysOptions).toEqual([]);
    expect(card({ command: "npm test", suggestedPrefixes: ["npm"] }).alwaysOptions[0]?.kind).toBe(
      "prefix"
    );
  });

  it("titles a group question with the count and names the mode that asks", () => {
    const view = card({ ...modeAsk, batch: { toolCallIds: ["c1", "c2", "c3"] } });
    expect(view.title).toBe("Apply 3 changes?");
    expect(view.subtitle).toBe("Approval mode: Ask before edits");
  });

  it("speaks German", () => {
    const view = card({ ...modeAsk, batch: { toolCallIds: ["c1", "c2"] } }, "de");
    expect(view.title).toBe("2 Änderungen anwenden?");
    expect(view.alwaysOptions[0]?.label).toBe("Änderungen in diesem Chat erlauben");
  });
});

describe("permission card tool line over every rail tool", () => {
  it("is empty or a catalog phrase, never an identifier", () => {
    for (const toolName of Object.keys(TOOL_RAIL_TITLES)) {
      const subtitle = card({ toolName }).subtitle;
      expect(subtitle, toolName).not.toMatch(/_/);
      expect(subtitle, toolName).not.toBe(toolName.replace(/_/g, " "));
    }
  });
});

describe("permission card for an MCP tool", () => {
  const forcedAsk = {
    toolName: "mcp_pantry_post_note",
    reason: "The connector does not say what this tool does.",
    forced: true,
    rememberRule: sessionMcpRule("mcp_pantry_post_note", "Pantry · Post Note"),
    phrases: {
      fields: [
        { label: textPhrase("Note"), value: textPhrase("Buy basil"), depth: 0 },
        { label: textPhrase("Pinned"), value: phrase("ask.field.yes"), depth: 0 },
        {
          label: textPhrase("Body"),
          value: textPhrase("line one\nline two"),
          block: true as const,
          depth: 0
        }
      ]
    }
  };

  it("offers a forced ask for this chat only, never the saved tool", () => {
    const view = card(forcedAsk);
    expect(view.alwaysOptions).toMatchObject([{ kind: "rule" }]);
    expect(view.alwaysLabel).toBe("In this chat only: Pantry · Post Note");
  });

  it("renders the arguments as fields in the dialog's language", () => {
    expect(card(forcedAsk, "de").fields).toEqual([
      { label: "Note", value: "Buy basil", depth: 0 },
      { label: "Pinned", value: "Ja", depth: 0 },
      { label: "Body", value: "line one\nline two", block: true, depth: 0 }
    ]);
  });

  it("shows the tool's sentence only in the dialog's own language", () => {
    const withSentences = {
      ...forcedAsk,
      phrases: {
        ...forcedAsk.phrases,
        sentences: { en: "Posts the note Buy basil.", de: "Postet die Notiz Buy basil." }
      }
    };
    expect(card(withSentences).sentence).toBe("Posts the note Buy basil.");
    expect(card(withSentences, "de").sentence).toBe("Postet die Notiz Buy basil.");
    expect(card(withSentences, "ja").sentence).toBeUndefined();
  });

  it("shows no fields on a dry run's question", () => {
    const view = card({ ...forcedAsk, dryRun: { argsSummary: "" } });
    expect(view.fields).toBeUndefined();
  });
});
