/**
 * The editor's Name (title, `@` handle, where it lives) and What it does
 * (instructions, short description, model) sections. When it runs is
 * `AgentWhenCard`, the grants are `AgentPermissionEditor`, When it finishes is
 * `AgentAfterCard`. Each is a view over the draft: props in, `edit` patches out.
 */

import type { JSX } from "react";
import type { ChatProjectSummary } from "../../application/session-store.js";
import type { AgentDraft, AgentHandleIssue } from "../../domain/agent-editor.js";
import { AgentHomePicker } from "./AgentHomePicker.js";
import type { AgentModelRef, AgentView, ModelServingView } from "../../domain/agents.js";
import type { ModelThinkingView } from "../../domain/model-thinking.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Switch } from "../../ui/primitives/Switch.js";
import {
  SettingsCard,
  SettingsPaneCard,
  SettingsRow
} from "../../ui/primitives/SettingsPaneCard.js";
import {
  fontStacks,
  paletteFor,
  type ThemeMode,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import type { ProviderModelOption } from "../providers/model-catalog.js";
import { SettingsNote, SettingsTextFieldRow } from "../settings/settings-controls.js";
import { chipStyle } from "../../ui/primitives/Chip.js";
import { agentChipStyle } from "./AgentChips.js";
import { Field } from "./agent-form.js";
import { AgentFlowField } from "./AgentFlowField.js";
import { AgentModelField } from "./AgentModelField.js";
import { RunModeSwitch, ScriptFields, type ScriptEditGrants } from "./AgentScriptFields.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { TextArea, TextField } from "../../ui/primitives/TextField.js";

export interface CardProps {
  mode: ThemeMode;
  draft: AgentDraft;
  edit: (next: Partial<AgentDraft>) => void;
  locked: boolean;
}

/** The tool limit of a definition (a template's or the file's): each tool removable, or all at once to lift the limit. */
function ToolsField({
  mode,
  tools,
  locked,
  onChange
}: {
  mode: ThemeMode;
  tools: readonly string[];
  locked: boolean;
  onChange: (tools: string[]) => void;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  return (
    <div
      role="group"
      aria-label={uiText("agents.editor.toolsLabel")}
      style={{ display: "grid", gap: 6 }}
    >
      <span style={{ ...sizeStyle("caption", "medium"), color: palette.inkMuted }}>
        {uiText("agents.editor.toolsLabel")}
      </span>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        {tools.map((tool) => (
          <span key={tool} style={chipStyle(mode)}>
            <span style={{ fontFamily: fontStacks.mono }}>{tool}</span>
            <button
              type="button"
              disabled={locked}
              aria-label={uiText("agents.editor.removeTool", { tool })}
              onClick={() => onChange(tools.filter((entry) => entry !== tool))}
              style={{
                border: 0,
                background: "transparent",
                color: "inherit",
                display: "inline-flex"
              }}
            >
              <PhosphorGlyph id="x" size={iconSizes.tiny} />
            </button>
          </span>
        ))}
        <button
          type="button"
          disabled={locked}
          onClick={() => onChange([])}
          style={agentChipStyle(mode)}
        >
          {uiText("agents.editor.clearTools")}
        </button>
      </div>
      <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
        {uiText("agents.editor.toolsHint")}
      </span>
    </div>
  );
}

export function NameCard({
  mode,
  draft,
  edit,
  locked,
  handleIssue,
  focusHandle,
  homes,
  homeName
}: CardProps & {
  handleIssue: AgentHandleIssue | null;
  /** Put the cursor in the handle on arrival (the draft's handle is missing). */
  focusHandle?: boolean | undefined;
  /** The projects to choose from; null in the code runtime, where the agent belongs to the open workspace. */
  homes: readonly ChatProjectSummary[] | null;
  /** The name of the saved home project (shown when `homes` no longer lists it). */
  homeName?: string | null | undefined;
}): JSX.Element {
  const palette = paletteFor(mode);
  const showIssue = draft.handle.length > 0 || draft.handleEdited;
  return (
    <SettingsCard mode={mode}>
      <SettingsTextFieldRow
        key="title"
        mode={mode}
        id="agent-title"
        label={uiText("agents.editor.titleLabel")}
        value={draft.title}
        disabled={locked}
        placeholder={uiText("agents.editor.titlePlaceholder")}
        onChange={(event) => edit({ title: event.target.value })}
      />
      <SettingsRow
        key="handle"
        mode={mode}
        title={uiText("agents.editor.handleLabel")}
        detail={uiText("agents.editor.handleHint")}
      >
        <span aria-hidden="true" style={{ color: palette.inkMuted }}>
          @
        </span>
        <TextField
          size="large"
          mode={mode}
          id="agent-handle"
          aria-label={uiText("agents.editor.handleLabel")}
          ref={(element) => {
            if (element && focusHandle && !element.dataset.focused) {
              element.dataset.focused = "1";
              element.focus();
            }
          }}
          value={draft.handle}
          disabled={locked || !draft.isNew}
          aria-invalid={handleIssue !== null && draft.handle.length > 0}
          onChange={(event) => edit({ handle: event.target.value.trim(), handleEdited: true })}
          style={{ width: 276, fontFamily: fontStacks.mono }}
        />
      </SettingsRow>
      {showIssue && handleIssue ? (
        <SettingsNote key="handle-error" mode={mode}>
          <InlineError mode={mode} id="agent-handle-error">
            {uiText(`agents.editor.handleIssue.${handleIssue}`)}
          </InlineError>
        </SettingsNote>
      ) : null}
      {homes ? (
        <SettingsRow key="project" mode={mode} title={uiText("agents.editor.project")}>
          <AgentHomePicker
            mode={mode}
            projects={homes}
            value={draft.homeProjectId}
            valueName={homeName}
            disabled={locked}
            onChange={(homeProjectId) =>
              edit({
                homeProjectId,
                scope: homeProjectId === null && draft.scope === "user" ? "user" : "project"
              })
            }
          />
        </SettingsRow>
      ) : null}
      {homes && draft.homeProjectId === null ? (
        <SettingsRow key="everyProject" mode={mode} title={uiText("agents.editor.everyProject")}>
          <Switch
            mode={mode}
            checked={draft.scope === "user"}
            disabled={locked}
            label={uiText("agents.editor.everyProject")}
            onToggle={() => edit({ scope: draft.scope === "user" ? "project" : "user" })}
          />
        </SettingsRow>
      ) : null}
    </SettingsCard>
  );
}

export function WhatCard({
  mode,
  draft,
  edit,
  locked,
  model,
  focusPrompt,
  original,
  editGrants
}: CardProps & {
  /** Put the cursor in the instructions on arrival (a template that needs the user's text). */
  focusPrompt?: boolean | undefined;
  /** The saved agent: its script verdict (`scriptGranted`) is about the saved definition. */
  original: AgentView | null;
  editGrants: ScriptEditGrants;
  model: {
    appDefault: AgentModelRef | null;
    options: ReadonlyArray<ProviderModelOption>;
    servingFor: (model: AgentModelRef) => Promise<ModelServingView | null>;
    thinkingFor: (model: AgentModelRef) => Promise<ModelThinkingView | null>;
    openProviders?: (() => void) | undefined;
    listFlows: () => Promise<string[] | null>;
  };
}): JSX.Element {
  const script = draft.mode === "script";
  return (
    <SettingsPaneCard
      mode={mode}
      title={uiText("agents.editor.what")}
      accessory={
        <RunModeSwitch
          mode={mode}
          value={draft.mode}
          disabled={locked}
          onChange={(next) => edit({ mode: next })}
        />
      }
    >
      {script ? (
        <ScriptFields
          mode={mode}
          draft={draft}
          original={original}
          locked={locked}
          edit={edit}
          editGrants={editGrants}
        />
      ) : (
        <Field mode={mode} id="agent-prompt" label={uiText("agents.editor.promptLabel")} prominent>
          <TextArea
            mode={mode}
            fluid
            id="agent-prompt"
            ref={(element) => {
              if (element && focusPrompt && !element.dataset.focused) {
                element.dataset.focused = "1";
                element.focus();
              }
            }}
            value={draft.prompt}
            disabled={locked}
            rows={8}
            placeholder={uiText("agents.editor.promptPlaceholder")}
            onChange={(event) => edit({ prompt: event.target.value })}
            style={{ fontFamily: fontStacks.prose, ...sizeStyle("body") }}
          />
        </Field>
      )}
      <Field
        mode={mode}
        id="agent-description"
        label={uiText("agents.editor.descriptionLabel")}
        hint={uiText("agents.editor.descriptionHint")}
        prominent
      >
        <TextField
          mode={mode}
          fluid
          id="agent-description"
          value={draft.description}
          disabled={locked}
          onChange={(event) => edit({ description: event.target.value })}
        />
      </Field>
      {script || draft.tools.length === 0 ? null : (
        <ToolsField
          mode={mode}
          tools={draft.tools}
          locked={locked}
          onChange={(tools) => edit({ tools })}
        />
      )}
      {script ? null : (
        <AgentFlowField
          mode={mode}
          value={draft.workflow}
          disabled={locked}
          listFlows={model.listFlows}
          onChange={(workflow) => edit({ workflow })}
        />
      )}
      {script ? null : (
        <AgentModelField
          mode={mode}
          value={draft.model}
          thinking={draft.thinking}
          appDefault={model.appDefault}
          modelOptions={model.options}
          disabled={locked}
          onChange={(next) => edit({ model: next, thinking: null })}
          onThinking={(level) => edit({ thinking: level })}
          servingFor={model.servingFor}
          thinkingFor={model.thinkingFor}
          openProviders={model.openProviders}
        />
      )}
    </SettingsPaneCard>
  );
}
