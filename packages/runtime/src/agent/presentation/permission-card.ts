/**
 * The text of a permission dialog: title, tool label, what will run and the
 * scopes an answer may be remembered for, built once here so no client keeps
 * its own copy. Built as catalog phrases (`ask.card.*`) and rendered per
 * connection like the rest of the dialog (`ipc/localized-state.ts`).
 */

import type { AgentState } from "../../contracts/agent-state.js";
import { ACCEPT_EDITS_MODE } from "../../permissions/approval-mode.js";
import {
  joinedPhrase,
  phrase,
  renderBasePhrase,
  textPhrase
} from "../../display-catalog/render-phrase.js";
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
import { parseSessionShellRule, parseWideningRule } from "../../permissions/session-shell-rules.js";
import { PACKAGE_DOWNLOADS_LABEL } from "../../sandbox/network-policy.js";
import { publishesSignedIn } from "../../sandbox/shell/git-segment.js";
import { findMatchingSegment } from "../../sandbox/shell/shell-command-segments.js";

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

/** Some part of the line changes something at the hosting service in the user's name. */
function publishes(command: string): boolean {
  return findMatchingSegment(command, publishesSignedIn) !== undefined;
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
  if (ask.rememberPathPrefix) {
    return phrase(
      ask.readsOutside ? "ask.card.title_outside_read" : "ask.card.title_outside_write"
    );
  }
  if (isMcpTool(ask.toolName)) return phrase("ask.card.title_approval");
  if (ask.toolName === "browser") return phrase("ask.card.title_browser");
  if (isShellTaskInput(ask.toolName)) return phrase("ask.card.title_stdin");
  if (isCommandTool(ask.toolName) && shownCommand(ask)) {
    return phrase(ask.leavesSandbox ? "ask.card.title_command_outside" : "ask.card.title_command");
  }
  return phrase("ask.card.title_approval");
}

/**
 * What the tool is about to do, from the rail's running title (a done form
 * would claim success before the answer) — only where the preview shows a
 * command. Without one the preview is the tool's own description of the
 * action, and a second line would say it again. A command that may open the
 * sandbox says what either yes opens.
 */
function toolLabelPhrase(ask: PendingAsk): DisplayPhrase | undefined {
  if (isMcpTool(ask.toolName)) return textPhrase(resolveMcpRailTitle(ask.toolName));
  if (ask.rememberPathPrefix) return textPhrase(ask.rememberPathPrefix);
  if (isShellTaskInput(ask.toolName)) return phrase("ask.card.shell_stdin");
  if (ask.toolName === "browser") return phrase("ask.card.browser");
  const { rememberRule } = ask;
  if (rememberRule && parseWideningRule(rememberRule.rule)) {
    return phrase("ask.card.widening_why", { what: rememberRule.label });
  }
  if (isCommandTool(ask.toolName) && publishes(ask.command ?? "")) {
    return phrase("ask.card.publishes");
  }
  if (ask.asksEachTime) return phrase("ask.card.asks_each_time");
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

/** Only beside the command or the change itself: any other preview already is that text. */
function whyPhrase(ask: PendingAsk): DisplayPhrase | undefined {
  return shownCommand(ask) || ask.diff ? ask.phrases?.why : undefined;
}

function ruleOption(ask: PendingAsk, rule: { rule: string; label: string }) {
  const { label } = rule;
  if (rule.rule.startsWith(CHAT_RULE_PREFIX)) {
    // A line of several programs is allowed as it stands, not by the first one's name.
    const command = ask.command?.trim();
    if (command && parseSessionShellRule(rule.rule)?.[0] === command) {
      return {
        label: phrase("ask.card.always_chat_exact"),
        help: phrase("ask.card.help_chat_exact")
      };
    }
    return {
      label: phrase("ask.card.always_chat", { label }),
      help: phrase("ask.card.help_chat", { label })
    };
  }
  if (parseWideningRule(rule.rule)) {
    const general = ask.generalChats === true;
    // A list of registries is cut on the button; the subtitle names them.
    const named =
      label === PACKAGE_DOWNLOADS_LABEL
        ? phrase(general ? "ask.card.always_downloads_general" : "ask.card.always_downloads")
        : phrase(general ? "ask.card.always_widening_general" : "ask.card.always_widening", {
            label
          });
    return {
      label: named,
      help: phrase("ask.card.help_widening", { label })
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

/** What a remembered command choice covers, before it is asked for how far. */
interface CommandChoice {
  id: "prefix" | "program";
  names: string[];
  /** The heading over its two scopes. */
  group: DisplayPhrase;
  /** What it covers, for the line that says both. */
  what: DisplayPhrase;
  help: DisplayPhrase;
}

function prefixChoice(names: string[]): CommandChoice {
  const first = names[0] ?? "";
  const more = { first, count: names.length - 1 };
  return {
    id: "prefix",
    names,
    group: names.length > 1 ? phrase("ask.card.group_prefix_more", more) : textPhrase(first),
    what:
      names.length > 1
        ? phrase("ask.card.always_prefix_more", more)
        : phrase("ask.card.always_prefix", { first }),
    help: phrase("ask.card.help_prefix", { commands: names.join(", ") })
  };
}

/** Every command of the line's programs: the wide choice, under the narrow one. */
function programChoice(names: string[]): CommandChoice {
  const what = phrase("ask.card.always_program", { programs: names.join(", ") });
  return {
    id: "program",
    names,
    group: what,
    what,
    help: phrase("ask.card.help_program", { programs: names.join(", ") })
  };
}

/** The choice also keeps what the question opens, for the project. */
function helpWithOpened(help: DisplayPhrase, label: string): DisplayPhrase {
  return joinedPhrase("ask.layout.paragraphs", [help, phrase("ask.card.help_widening", { label })]);
}

/** How far each choice reaches; what the question opens stays with the project under both. */
function scopePhrases(generalChats: boolean, opened: string | undefined) {
  const here = phrase(generalChats ? "ask.card.scope_general_chats" : "ask.card.scope_project");
  const everywhere = phrase("ask.card.scope_everywhere");
  if (!opened) return { project: here, global: everywhere };
  return {
    project: phrase("ask.card.scope_opens", { scope: here, label: opened }),
    global: phrase("ask.card.scope_opens_here", { scope: everywhere, label: opened })
  };
}

/** Each choice for the project first, then for every project. */
function commandOptions(
  choices: readonly CommandChoice[],
  scopes: ReturnType<typeof scopePhrases>
): PermissionAlwaysOptionPhrases[] {
  return choices.flatMap(({ id, names, group, what, help }) =>
    (["project", "global"] as const).map((scope): PermissionAlwaysOptionPhrases => {
      const shortLabel = scopes[scope];
      return {
        id: scope === "project" ? id : `${id}-everywhere`,
        kind: "prefix",
        value: names[0] ?? "",
        values: names,
        scope,
        group,
        shortLabel,
        label: phrase("ask.card.always_scoped", { scope: shortLabel, what }),
        help
      };
    })
  );
}

const folderName = (folder: string): string =>
  folder.split(/[\\/]/).findLast((part) => part) ?? folder;

/** The button text: "Always allow" alone would not say what the one thing on offer is. */
function alwaysLabelPhrase(options: readonly PermissionAlwaysOptionPhrases[]): DisplayPhrase {
  const [first, ...others] = options;
  if (first && others.length === 0 && (first.kind === "rule" || first.kind === "mode")) {
    return first.label;
  }
  if (first?.kind === "path" && others.length === 0) {
    return phrase("ask.card.always_named", { what: `${folderName(first.value)}/` });
  }
  if (first?.scope && others.every((option) => option.values === first.values)) {
    const more = { first: first.value, count: (first.values?.length ?? 1) - 1 };
    const what = more.count > 0 ? phrase("ask.card.group_prefix_more", more) : first.value;
    return phrase("ask.card.always_named", { what });
  }
  return phrase("ask.card.always");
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
      help: phrase(ask.readsOutside ? "ask.card.help_path_read" : "ask.card.help_path", { folder })
    });
  }
  const prefixes = (ask.suggestedPrefixes ?? []).filter((prefix) => prefix.trim());
  const widening =
    ask.rememberRule && parseWideningRule(ask.rememberRule.rule) ? ask.rememberRule : undefined;
  // The host alone would leave the command asking: the command's own choices keep both.
  const keptWithCommand = widening && prefixes.length > 0;
  if (ask.rememberRule && !keptWithCommand) {
    options.push({
      kind: "rule",
      value: ask.rememberRule.rule,
      ...ruleOption(ask, ask.rememberRule)
    });
  }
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
  const opened = keptWithCommand ? widening.label : undefined;
  const choices = [
    ...(prefixes.length > 0 ? [prefixChoice(prefixes)] : []),
    ...(ask.programPrefixes?.length ? [programChoice(ask.programPrefixes)] : [])
  ].map((choice) => (opened ? { ...choice, help: helpWithOpened(choice.help, opened) } : choice));
  return [...options, ...commandOptions(choices, scopePhrases(ask.generalChats === true, opened))];
}

export function permissionCardPhrases(ask: PendingAsk): PermissionCardPhrases {
  const alwaysOptions = alwaysOptionPhrases(ask);
  const preview = previewPhrase(ask);
  const why = whyPhrase(ask);
  const subtitle = subtitlePhrase(ask);
  const fields = ask.dryRun ? undefined : ask.phrases?.fields;
  const sentences = ask.dryRun ? undefined : ask.phrases?.sentences;
  return {
    title: titlePhrase(ask),
    ...(subtitle ? { subtitle } : {}),
    ...(preview ? { preview } : {}),
    ...(why ? { why } : {}),
    ...(fields?.length ? { fields } : {}),
    ...(sentences ? { sentences } : {}),
    alwaysLabel: alwaysLabelPhrase(alwaysOptions),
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
    ...(card.why ? { why: text(card.why) } : {}),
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
      ...(option.values ? { values: option.values } : {}),
      ...(option.scope ? { scope: option.scope } : {}),
      ...(option.group ? { group: text(option.group) } : {}),
      ...(option.shortLabel ? { shortLabel: text(option.shortLabel) } : {})
    }))
  };
}
