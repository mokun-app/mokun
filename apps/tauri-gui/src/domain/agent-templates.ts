/**
 * The template gallery of the Agents page: the runtime's catalog
 * (`listAgentTemplates`, decoded by `domain/agents.ts`) grouped by category,
 * and the editor pre-fill a template becomes. The words and the definitions
 * are the runtime's; the client only places them and points the editor at the
 * piece the user still has to fill in (`setup`).
 */

import { uiText } from "../i18n/ui-text.js";
import type { AgentPrefill } from "./agent-editor.js";
import type { AgentTrigger } from "./agents.js";
import type { AgentTemplateView } from "./agent-templates-wire.js";
import { formatLocale } from "./ui-locale.js";

/** The catalog's order; a newer category reads after these. */
export const TEMPLATE_CATEGORIES = [
  "work",
  "documents",
  "learning",
  "home",
  "watchers",
  "on_call"
] as const;

type KnownCategory = (typeof TEMPLATE_CATEGORIES)[number];

function isKnownCategory(category: string): category is KnownCategory {
  return (TEMPLATE_CATEGORIES as readonly string[]).includes(category);
}

/** The chip text of a category; a category this client does not know reads as the runtime sent it. */
export function templateCategoryLabel(category: string): string {
  return isKnownCategory(category) ? uiText(`agents.templates.category.${category}`) : category;
}

/** The categories present in `templates`, catalog order first. */
export function templateCategories(templates: readonly AgentTemplateView[]): string[] {
  const present = new Set(templates.map((template) => template.category));
  const known = TEMPLATE_CATEGORIES.filter((category) => present.has(category));
  const extra = [...present].filter((category) => !isKnownCategory(category)).sort();
  return [...known, ...extra];
}

/** The templates of `category` (all when null), in the runtime's order. */
export function templatesIn(
  templates: readonly AgentTemplateView[],
  category: string | null
): AgentTemplateView[] {
  return category === null
    ? [...templates]
    : templates.filter((template) => template.category === category);
}

function firstIndex(triggers: readonly AgentTrigger[], kind: AgentTrigger["kind"]): number {
  return triggers.findIndex((trigger) => trigger.kind === kind);
}

/**
 * The editor pre-fill of a template under `handle` (the runtime's free one for the
 * template's). The first `setup` hint decides
 * what the editor opens on: a folder trigger to point at a real folder, a time
 * (the template's schedule, else a one-time reminder) or the instructions.
 */
export function templatePrefill(
  template: AgentTemplateView,
  handle: string,
  /** False in a code workspace (Swift `seed(editsTriggers:)`): no trigger, no trigger sheet. */
  editsTriggers = true
): AgentPrefill {
  const prefill: AgentPrefill = {
    handle,
    title: template.title,
    description: template.description,
    prompt: template.instruction,
    triggers: editsTriggers ? template.triggers : [],
    tools: template.tools,
    grants: template.grants,
    notifyMode: template.notifyMode,
    session: template.session,
    deliverFile: template.deliver.includes("file")
  };
  const need = template.setup[0];
  if (!editsTriggers) {
    return template.setup.includes("text") ? { ...prefill, focus: "prompt" } : prefill;
  }
  if (need === "folder") {
    const index = firstIndex(template.triggers, "folder");
    return { ...prefill, sheet: "folder", ...(index >= 0 ? { sheetIndex: index } : {}) };
  }
  if (need === "time") {
    const index = firstIndex(template.triggers, "schedule");
    return index >= 0
      ? { ...prefill, sheet: "schedule", sheetIndex: index }
      : { ...prefill, sheet: "once" };
  }
  if (need === "text") return { ...prefill, focus: "prompt" };
  return prefill;
}

/** Whether "Use template" first asks for the folder the template watches. */
export function templateAsksFolder(template: AgentTemplateView): boolean {
  return template.setup[0] === "folder" && Boolean(template.grantFolder);
}

/**
 * The template with the picked folder in place of its `grantFolder` text, in
 * every folder trigger path and every grant (plain text replace: no pattern).
 */
export function templateWithFolder(template: AgentTemplateView, folder: string): AgentTemplateView {
  const placeholder = template.grantFolder;
  if (!placeholder || placeholder === folder) return template;
  const swap = (value: string): string => value.split(placeholder).join(folder);
  return {
    ...template,
    triggers: template.triggers.map((trigger) =>
      trigger.kind === "folder" ? { ...trigger, path: swap(trigger.path) } : trigger
    ),
    grants: template.grants.map(swap),
    grantFolder: folder
  };
}

/** The hint line under a template: what the user still fills in. */
export function templateSetupText(template: AgentTemplateView): string | null {
  const need = template.setup[0];
  return need === "folder" || need === "time" || need === "text"
    ? uiText(`agents.templates.setup.${need}`)
    : null;
}

export interface ConnectorState {
  title: string;
  connected: boolean;
}

export interface ConnectorNeed {
  id: string;
  title: string;
}

/**
 * The connectors of a template that are not connected yet. A connector the
 * catalog does not list (or has not loaded) is left out: nothing to offer.
 */
export function missingConnectors(
  template: AgentTemplateView,
  states: ReadonlyMap<string, ConnectorState>
): ConnectorNeed[] {
  return template.connectors.flatMap((id) => {
    const state = states.get(id);
    return state && !state.connected ? [{ id, title: state.title }] : [];
  });
}

/** "Needs Linear or Notion": the names in the language's list form. */
export function connectorNeedText(needs: readonly ConnectorNeed[]): string {
  const names = new Intl.ListFormat(formatLocale, { style: "long", type: "disjunction" }).format(
    needs.map((need) => need.title)
  );
  return uiText("agents.templates.needs", { names });
}
