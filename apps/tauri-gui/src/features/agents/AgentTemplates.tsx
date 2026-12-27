/**
 * The template gallery under the list: the runtime's ready agents in the UI
 * language, filtered by category chips. A card opens the editor pre-filled and
 * pointed at the piece the user still has to fill in; a template that works
 * with a connector says so and offers "Connect" (the MCP connector pane). The
 * catalog and its words are the runtime's (`listAgentTemplates`).
 */

import { useState, type JSX } from "react";
import type { AgentEditorServices } from "../../app/use-agent-editor-services.js";
import type { AgentTemplates as AgentTemplatesState } from "../../app/use-agent-templates.js";
import type { AgentPrefill } from "../../domain/agent-editor.js";
import {
  connectorNeedText,
  missingConnectors,
  templateCategories,
  templateAsksFolder,
  templateCategoryLabel,
  templatePrefill,
  templatesIn,
  templateSetupText,
  templateWithFolder
} from "../../domain/agent-templates.js";
import type { AgentTemplateView } from "../../domain/agent-templates-wire.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { paletteFor, radii, type ThemeMode, iconSizes, sizeStyle } from "../../ui/theme/tokens.js";
import { SectionLabel } from "./agent-form.js";

function CategoryChips({
  mode,
  categories,
  selected,
  onSelect
}: {
  mode: ThemeMode;
  categories: readonly string[];
  selected: string | null;
  onSelect: (category: string | null) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const chip = (value: string | null, label: string): JSX.Element => {
    const on = selected === value;
    return (
      <button
        key={value ?? "all"}
        type="button"
        aria-pressed={on}
        onClick={() => onSelect(value)}
        style={{
          minHeight: 28,
          padding: "0 12px",
          borderRadius: radii.control,
          ...sizeStyle("caption", "semibold"),
          border: `1px solid ${on ? palette.accentFill : palette.borderSoft}`,
          background: on ? palette.panelMuted : "transparent",
          color: on ? palette.accent : palette.inkSecondary
        }}
      >
        {label}
      </button>
    );
  };
  return (
    <div
      role="group"
      aria-label={uiText("agents.templates.categories")}
      style={{ display: "flex", flexWrap: "wrap", gap: 8 }}
    >
      {chip(null, uiText("agents.templates.category.all"))}
      {categories.map((category) => chip(category, templateCategoryLabel(category)))}
    </div>
  );
}

function TemplateCard({
  mode,
  template,
  states,
  onPick,
  onConnect
}: {
  mode: ThemeMode;
  template: AgentTemplateView;
  states: AgentTemplatesState["connectors"];
  onPick: () => void;
  onConnect: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const needs = missingConnectors(template, states);
  const setup = templateSetupText(template);
  return (
    <div
      style={{
        display: "grid",
        gap: 8,
        alignContent: "start",
        padding: 14,
        borderRadius: radii.card,
        border: `1px solid ${palette.borderSoft}`,
        background: palette.panelBackground
      }}
    >
      <button
        type="button"
        aria-label={uiText("agents.templates.use", { title: template.title })}
        onClick={onPick}
        style={{
          display: "grid",
          gap: 4,
          padding: 0,
          border: 0,
          background: "transparent",
          textAlign: "start",
          color: palette.ink
        }}
      >
        <strong style={{ ...sizeStyle("bodySmall") }}>{template.title}</strong>
        <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
          {template.description}
        </span>
        {setup ? (
          <span style={{ ...sizeStyle("caption"), color: palette.inkSecondary }}>{setup}</span>
        ) : null}
      </button>
      {needs.length > 0 ? (
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span style={{ ...sizeStyle("caption"), color: palette.inkSecondary }}>
            <PhosphorGlyph id="plug" size={iconSizes.caption} /> {connectorNeedText(needs)}
          </span>
          <Button mode={mode} size="compact" variant="ghost" onClick={onConnect}>
            {uiText("agents.templates.connect")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function AgentTemplates({
  mode,
  commands,
  home,
  onPick,
  onConnect,
  onPickFolder
}: {
  mode: ThemeMode;
  commands: {
    templates: AgentTemplatesState;
    editor: Pick<AgentEditorServices, "suggestName">;
    /** A code workspace: an automation starts with `@` only, so a template brings no trigger. */
    triggersHidden: boolean;
  };
  /** The project a picked agent will live in; absent = the one on screen. */
  home?: string | null | undefined;
  onPick: (prefill: AgentPrefill) => void;
  onConnect: () => void;
  /** Native folder picker (null: cancelled); a template with a folder hint asks first. */
  onPickFolder?: (() => Promise<string | null>) | undefined;
}): JSX.Element | null {
  const [category, setCategory] = useState<string | null>(null);
  const { templates } = commands;
  const list = templates.list ?? [];
  if (list.length === 0) return null;
  const categories = templateCategories(list);
  const shown = templatesIn(list, category);
  /** The template's handle, made free by the runtime; kept as it is when it cannot answer. */
  const pick = async (template: AgentTemplateView, folder: string | null): Promise<void> => {
    const answer = await commands.editor.suggestName(template.title, template.handle, home);
    const chosen = folder ? templateWithFolder(template, folder) : template;
    onPick(templatePrefill(chosen, answer?.name ?? template.handle, !commands.triggersHidden));
  };
  return (
    <section aria-label={uiText("agents.templates.title")} style={{ display: "grid", gap: 10 }}>
      <SectionLabel mode={mode} title={uiText("agents.templates.title")} />
      <CategoryChips
        mode={mode}
        categories={categories}
        selected={category}
        onSelect={setCategory}
      />
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
          gap: 12
        }}
      >
        {shown.map((template) => (
          <TemplateCard
            key={template.id}
            mode={mode}
            template={template}
            states={templates.connectors}
            onPick={() => {
              const watches = !commands.triggersHidden && templateAsksFolder(template);
              if (!onPickFolder || !watches) {
                void pick(template, null);
                return;
              }
              // Cancelling the picker still opens the editor, on the folder sheet with the template's own text.
              void onPickFolder().then((folder) => pick(template, folder));
            }}
            onConnect={onConnect}
          />
        ))}
      </div>
    </section>
  );
}
