/**
 * The text of a permission dialog: title, tool label, what will run and the
 * scopes an answer may be remembered for, built once here so no client keeps
 * its own copy. Built as catalog phrases (`ask.card.*`) and rendered per
 * connection like the rest of the dialog (`ipc/localized-state.ts`).
 */

import type { AgentState } from "../../contracts/agent-state.js";
import { ACCEPT_EDITS_MODE } from "../../permissions/approval-mode.js";
import { phrase, renderBasePhrase, textPhrase } from "../../display-catalog/render-phrase.js";
import { renderStepPhrase } from "../../display-catalog/step-phrases.js";
import { BASE_DISPLAY_LOCALE, type DisplayLocale } from "../../utils/display-locale.js";
import { resolveMcpRailTitle } from "./mcp-step-phrases.js";
import { TOOL_RAIL_TITLES } from "./tool-rail-titles.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import type {
  PermissionAlwaysOption,
  PermissionAlwaysOptionPhrases,
  PermissionCardPhrases,
  PermissionField,
  PermissionPresentation
} from "../../contracts/permission-presentation.js";

type PendingAsk = NonNullable<AgentState["pendingPermission"]>;

/** The runtime's chat-scoped answer (`permissions/session-shell-grants.ts`): held in memory, never saved. */
const CHAT_RULE_PREFIX = "session-shell:";
const BROWSER_CONTROL_RULE = /^browser\((chrome-)?control:/;

/** Input sent to a running shell task, by any of its tools. */
function isShellTaskInput(toolName: string): boolean {
  return toolName === "shell_stdin" || toolName === "shell_task";
}

function isMcpTool(toolName: string): boolean {
  return toolName.startsWith("mcp_");
}

/** The tools whose card title already asks for exactly what they do. */
function isCommandTool(toolName: string): boolean {
  return toolName === "shell_exec" || toolName === "shell_start";
}

/** The command or compound parts the card shows; empty for a question about what a call left behind. */
function shownCommand(ask: PendingAsk): string {
  const command = ask.command?.trim() ?? "";
  return command || (ask.commandSegments ?? []).filter((part) => part.trim()).join("\n");
}

function titlePhrase(ask: PendingAsk): DisplayPhrase {
  if (ask.dryRun) {
    const tool = ask.reason.trim() || resolveMcpRailTitle(ask.toolName);
    return phrase("ask.card.title_dry_run", { tool });
  }
  if (ask.batch) return phrase("ask.card.title_batch", { count: ask.batch.toolCallIds.length });
  if (ask.safetyLevel === "secret_write") return phrase("ask.card.title_blocked");
  if (ask.rememberPathPrefix) return phrase("ask.card.title_outside_write");
  if (isMcpTool(ask.toolName)) return phrase("ask.card.title_approval");
  if (ask.toolName === "browser") return phrase("ask.card.title_browser");
  if (isShellTaskInput(ask.toolName)) return phrase("ask.card.title_stdin");
  if (isCommandTool(ask.toolName) && shownCommand(ask)) return phrase("ask.card.title_command");
  return phrase("ask.card.title_approval");
}

/**
 * What the tool is about to do, from the rail's running title (a done form
 * would claim success before the answer) — only where the preview shows a
 * command. Without one the preview is the tool's own description of the
 * action, and a second line would say it again.
 */
function toolLabelPhrase(ask: PendingAsk): DisplayPhrase | undefined {
  if (isMcpTool(ask.toolName)) return textPhrase(resolveMcpRailTitle(ask.toolName));
  if (ask.rememberPathPrefix) return textPhrase(ask.rememberPathPrefix);
  if (isShellTaskInput(ask.toolName)) return phrase("ask.card.shell_stdin");
  if (ask.toolName === "browser") return phrase("ask.card.browser");
  if (isCommandTool(ask.toolName) || !ask.command?.trim()) return undefined;
  const running = TOOL_RAIL_TITLES[ask.toolName.toLowerCase()]?.running;
  return running ? { key: running } : undefined;
}

/** Names the sub-agent that made the call, so the user knows who asks. */
function subtitlePhrase(ask: PendingAsk): DisplayPhrase | undefined {
  if (ask.batch) return phrase("ask.card.mode_why");
  const base = ask.dryRun ? phrase("ask.card.dry_run_explain") : toolLabelPhrase(ask);
  const name = ask.requestedBy?.name;
  if (!name) return base;
  return base
    ? phrase("ask.card.sub_agent", { name, detail: base })
    : phrase("ask.card.sub_agent_only", { name });
}

/** What will run: the command, else a shell task's input, else the compound's parts, else the runtime's own description. */
function previewPhrase(ask: PendingAsk): DisplayPhrase | undefined {
  if (ask.dryRun) return undefined;
  const reason = ask.phrases?.reason ?? textPhrase(ask.reason.trim() || ask.toolName);
  if (isShellTaskInput(ask.toolName) && !ask.command?.trim()) return reason;
  const command = shownCommand(ask);
  return command ? textPhrase(command) : reason;
}

function ruleOption(ask: PendingAsk, rule: { rule: string; label: string }) {
  const { label } = rule;
  if (rule.rule.startsWith(CHAT_RULE_PREFIX)) {
    return {
      label: phrase("ask.card.always_chat", { label }),
      help: phrase("ask.card.help_chat", { label })
    };
  }
  const help =
    ask.toolName !== "browser"
      ? phrase("ask.card.help_on", { label })
      : BROWSER_CONTROL_RULE.test(rule.rule)
        ? phrase("ask.card.help_browser_control", { label })
        : phrase("ask.card.help_browser", { label });
  return { label: phrase("ask.card.always_on", { label }), help };
}

function prefixOption(prefixes: readonly string[]) {
  const first = prefixes[0] ?? "";
  return {
    label:
      prefixes.length > 1
        ? phrase("ask.card.always_prefix_more", { first, count: prefixes.length - 1 })
        : phrase("ask.card.always_prefix", { first }),
    help: phrase("ask.card.help_prefix", { commands: prefixes.join(", ") })
  };
}

/** Every command of the line's programs: the wide choice, under the narrow one. */
function programOption(programs: string[]): PermissionAlwaysOptionPhrases {
  const names = programs.join(", ");
  return {
    id: "program",
    kind: "prefix",
    value: programs[0] ?? "",
    values: programs,
    label: phrase("ask.card.always_program", { programs: names }),
    help: phrase("ask.card.help_program", { programs: names })
  };
}

/** A choice the button names itself when it is the only one: "Always" alone would not say how far it reaches. */
function namesItself(option: PermissionAlwaysOptionPhrases): boolean {
  return option.kind === "rule" || option.kind === "mode" || option.id === "program";
}

/**
 * The scopes an answer may be remembered for, in one order: the folder, the
 * settings rule, then the command prefixes, their programs or the MCP tool. A refused or flagged
 * call, a dry run and a forced ask offer nothing remembered by command or tool:
 * the user decides each of those every time, and a sandbox escalation must not
 * become a standing rule (the policy already withholds its prefixes).
 */
function alwaysOptionPhrases(ask: PendingAsk): PermissionAlwaysOptionPhrases[] {
  if (ask.safetyLevel || ask.dryRun) return [];
  // The mode alone asked: nothing else is rememberable, and the one answer is the mode itself.
  if (ask.modeOnly) {
    return [
      {
        kind: "mode",
        value: ACCEPT_EDITS_MODE,
        label: phrase("ask.card.always_mode"),
        help: phrase("ask.card.help_mode")
      }
    ];
  }
  const options: PermissionAlwaysOptionPhrases[] = [];
  if (ask.rememberPathPrefix) {
    const folder = ask.rememberPathPrefix;
    options.push({
      kind: "path",
      value: folder,
      label: phrase("ask.card.always_path", { folder }),
      help: phrase("ask.card.help_path", { folder })
    });
  }
  if (ask.rememberRule) {
    options.push({
      kind: "rule",
      value: ask.rememberRule.rule,
      ...ruleOption(ask, ask.rememberRule)
    });
  }
  const prefixes = (ask.suggestedPrefixes ?? []).filter((prefix) => prefix.trim());
  if (isMcpTool(ask.toolName)) {
    if (!ask.forced) {
      const names = prefixes.length > 0 ? prefixes : [ask.toolName];
      options.push({
        kind: "mcpTool",
        value: names[0] ?? ask.toolName,
        values: names,
        label: phrase("ask.card.always_mcp_tool", { tool: resolveMcpRailTitle(ask.toolName) }),
        help: phrase("ask.card.help_mcp_tool")
      });
    }
    return options;
  }
  if (prefixes.length > 0) {
    options.push({
      kind: "prefix",
      value: prefixes[0] ?? "",
      values: prefixes,
      ...prefixOption(prefixes)
    });
  }
  if (ask.programPrefixes?.length) options.push(programOption(ask.programPrefixes));
  return options;
}

export function permissionCardPhrases(ask: PendingAsk): PermissionCardPhrases {
  const alwaysOptions = alwaysOptionPhrases(ask);
  const preview = previewPhrase(ask);
  const subtitle = subtitlePhrase(ask);
  const fields = ask.dryRun ? undefined : ask.phrases?.fields;
  const sentences = ask.dryRun ? undefined : ask.phrases?.sentences;
  const [only] = alwaysOptions;
  return {
    title: titlePhrase(ask),
    ...(subtitle ? { subtitle } : {}),
    ...(preview ? { preview } : {}),
    ...(fields?.length ? { fields } : {}),
    ...(sentences ? { sentences } : {}),
    alwaysLabel:
      only && namesItself(only) && alwaysOptions.length === 1
        ? only.label
        : phrase("ask.card.always"),
    alwaysOptions
  };
}

/** The card in one language; a phrase that cannot render there falls back to the base language. */
export function renderPermissionCard(
  card: PermissionCardPhrases,
  locale?: DisplayLocale
): PermissionPresentation {
  const text = (value: DisplayPhrase): string =>
    (locale ? renderStepPhrase(locale, value) : undefined) ?? renderBasePhrase(value);
  // Only the dialog's own language: a sentence in another one would mix languages on the card.
  const sentence = card.sentences?.[locale ?? BASE_DISPLAY_LOCALE];
  return {
    title: text(card.title),
    subtitle: card.subtitle ? text(card.subtitle) : "",
    ...(card.preview ? { preview: text(card.preview) } : {}),
    ...(sentence ? { sentence } : {}),
    ...(card.fields
      ? {
          fields: card.fields.map((field): PermissionField => ({
            label: text(field.label),
            value: text(field.value),
            ...(field.hint ? { hint: text(field.hint) } : {}),
            ...(field.block ? { block: true as const } : {}),
            depth: field.depth
          }))
        }
      : {}),
    alwaysLabel: text(card.alwaysLabel),
    alwaysOptions: card.alwaysOptions.map((option): PermissionAlwaysOption => ({
      id: option.id ?? option.kind,
      kind: option.kind,
      label: text(option.label),
      help: text(option.help),
      value: option.value,
      ...(option.values ? { values: option.values } : {})
    }))
  };
}
