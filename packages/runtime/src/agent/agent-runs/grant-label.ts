/**
 * A grant rule or a tool name as a person reads it. The words come from the
 * tool-label owner (`formatters/tool-labels.ts`); this only turns a rule into
 * the tool call it covers.
 */

import { formatToolLabel, toolLabelPhrase } from "../presentation/formatters/tool-labels.js";
import type { DisplayLocale } from "../../utils/display-locale.js";
import { renderStepPhrase } from "../../display-catalog/step-phrases.js";
import { parsePermissionRule } from "../../permissions/permission-rule-parse.js";

export interface GrantLabel {
  rule: string;
  label: string;
}

/** `my-server` → `My server`. */
export function serverDisplay(server: string): string {
  const spaced = server.replace(/[-_]/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** The tool call a grant rule covers, as the label owner takes it; null for a server-wide or unreadable rule. */
function grantCall(rule: string): { toolName: string; args?: Record<string, string> } | null {
  const parsed = parsePermissionRule(rule, "allow", "session");
  const toolName = parsed?.tools[0];
  if (!parsed || parsed.mcpPrefix || !toolName) return null;
  const pattern = parsed.pattern;
  const args =
    pattern?.kind === "command"
      ? { command: pattern.value }
      : pattern?.kind === "path"
        ? { path: pattern.glob }
        : pattern?.kind === "domain"
          ? { url: `https://${pattern.host}` }
          : undefined;
  return { toolName, ...(args ? { args } : {}) };
}

/** The label of what a grant rule allows; the rule text itself when it does not parse. */
export function grantLabel(rule: string): string {
  const parsed = parsePermissionRule(rule, "allow", "session");
  if (!parsed) return rule;
  if (parsed.mcpPrefix && parsed.mcpServer) return serverDisplay(parsed.mcpServer);
  const call = grantCall(rule);
  return call ? formatToolLabel(call) : rule;
}

/** {@link grantLabel} in a catalog language (a tool call's words come from the display catalog). */
export function grantLabelIn(rule: string, locale: DisplayLocale): string {
  const call = grantCall(rule);
  const phrase = call ? toolLabelPhrase(call) : undefined;
  return (phrase && renderStepPhrase(locale, phrase)) ?? grantLabel(rule);
}

export function grantLabels(rules: readonly string[]): GrantLabel[] {
  return rules.map((rule) => ({ rule, label: grantLabel(rule) }));
}

/** The label of a tool call by its Mokun tool name (a run's ask or step). */
export function toolNameLabel(toolName: string, command?: string): string {
  return formatToolLabel({ toolName, ...(command ? { args: { command } } : {}) });
}
