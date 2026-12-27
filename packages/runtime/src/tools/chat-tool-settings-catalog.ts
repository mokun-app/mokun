/**
 * The Settings › Active tools list: every chat builtin the user may switch off
 * (`isChatToolDeferrable`), each under the first catalog group that names it,
 * with the tokens its schema costs in the frozen chat block it is sent in
 * (`buildFrozenWireToolSpecs`, compacted — not the raw definition), whether a
 * default chat defers it and whether it is on the wire for the user's current
 * choices (`resolveChatDeferredToolNames`), and the few switches the
 * onboarding offers. Clients localize groups and choices by `id`;
 * the tool name is the identifier, shown as is.
 */
import { buildFrozenWireToolSpecs } from "./wire-tool-specs.js";
import type { ProviderToolDefinition } from "../provider/openai-compatible-gateway.js";
import { countTokensMemo } from "../utils/tokenizer.js";
import {
  CHAT_DOCUMENT_EDIT,
  CHAT_DOCUMENT_PRESENTATION,
  CHAT_DOCUMENT_SPREADSHEET,
  CHAT_TOOL_GROUP_LABELS,
  CHAT_TOOL_GROUP_MEMBERS,
  CHAT_TOOL_GROUP_ORDER,
  type ChatToolGroupId
} from "./chat-tool-groups.js";
import {
  isChatToolDeferrable,
  isChatToolDeferredByDefault,
  resolveChatDeferredToolNames,
  resolveChatToolSurface,
  type ChatToolOverrides
} from "./chat-tool-surface.js";

export interface ChatToolSettingsTool {
  name: string;
  /** Tokens of its frozen wire schema (o200k; a model's own tokenizer and template differ a little). */
  tokens: number;
  /** A default chat keeps this tool off the wire until the user pins it on. */
  defaultDeferred: boolean;
  /** On the wire for the choices the catalog was built with. */
  active: boolean;
}

export interface ChatToolSettingsGroup {
  id: ChatToolGroupId;
  /** English label; clients show their own translation for `id`. */
  label: string;
  tools: ChatToolSettingsTool[];
}

/** One onboarding switch: a set of tools turned off and on together. */
export interface ChatToolSettingsChoice {
  id: string;
  /** English label; clients show their own translation for `id`. */
  label: string;
  tools: ChatToolSettingsTool[];
}

export interface ChatToolSettingsCatalog {
  groups: ChatToolSettingsGroup[];
  onboarding: ChatToolSettingsChoice[];
  /** Schema tokens of the listed tools that are `active`, and of all of them. */
  tokensOn: number;
  tokensAll: number;
}

/**
 * The onboarding offers only large schemas a chat rarely needs: a tool that is
 * off is found by search on first use, so switching off a tool most chats use
 * would make answers slower, not faster. Word is its renderer alone —
 * `get_artifact_craft` in its group serves pages too.
 */
const ONBOARDING_CHOICES: ReadonlyArray<{ id: string; label: string; tools: readonly string[] }> = [
  { id: "word", label: "Word", tools: ["create_document"] },
  { id: "spreadsheets", label: "Excel", tools: CHAT_DOCUMENT_SPREADSHEET },
  { id: "presentations", label: "PowerPoint", tools: CHAT_DOCUMENT_PRESENTATION },
  { id: "office_edits", label: "Edit Office files", tools: CHAT_DOCUMENT_EDIT },
  { id: "whiteboards", label: "Whiteboards", tools: ["create_whiteboard_artifact"] },
  { id: "browser", label: "Browser control", tools: ["browser"] }
];

export function buildChatToolSettingsCatalog(
  definitions: readonly ProviderToolDefinition[],
  overrides: ChatToolOverrides = {}
): ChatToolSettingsCatalog {
  const groups = buildSettingsGroups(definitions, overrides);
  const tools = groups.flatMap((group) => group.tools);
  const listed = new Map(tools.map((tool) => [tool.name, tool]));
  const onboarding = ONBOARDING_CHOICES.map((choice) => ({
    id: choice.id,
    label: choice.label,
    tools: choice.tools.flatMap((name) => {
      const tool = listed.get(name);
      return tool ? [tool] : [];
    })
  })).filter((choice) => choice.tools.length > 0);
  return {
    groups,
    onboarding,
    tokensOn: sumTokens(tools.filter((tool) => tool.active)),
    tokensAll: sumTokens(tools)
  };
}

function sumTokens(tools: readonly ChatToolSettingsTool[]): number {
  return tools.reduce((sum, tool) => sum + tool.tokens, 0);
}

function buildSettingsGroups(
  definitions: readonly ProviderToolDefinition[],
  overrides: ChatToolOverrides
): ChatToolSettingsGroup[] {
  const deferred = resolveChatDeferredToolNames(overrides);
  const surface = new Set(resolveChatToolSurface("default"));
  const wire = buildFrozenWireToolSpecs(
    definitions.filter((tool) => surface.has(tool.function.name)),
    { intentTracing: false, chatSurface: true }
  );
  const byName = new Map(wire.map((tool) => [tool.function.name, tool]));
  const listed = new Set<string>();
  const groups: ChatToolSettingsGroup[] = [];
  for (const id of CHAT_TOOL_GROUP_ORDER) {
    const tools: ChatToolSettingsTool[] = [];
    for (const name of CHAT_TOOL_GROUP_MEMBERS[id]) {
      const definition = byName.get(name);
      if (listed.has(name) || !definition || !surface.has(name) || !isChatToolDeferrable(name)) {
        continue;
      }
      listed.add(name);
      tools.push({
        name,
        tokens: countTokensMemo(JSON.stringify(definition)),
        defaultDeferred: isChatToolDeferredByDefault(name),
        active: !deferred.has(name)
      });
    }
    if (tools.length > 0) groups.push({ id, label: CHAT_TOOL_GROUP_LABELS[id], tools });
  }
  return groups;
}
