/**
 * "What" in script mode: the editor's Model / Script switch and the command a
 * script run executes. A script run has no model and nobody to ask, so the
 * command needs its own `Bash(<command>)` grant — one click adds exactly that
 * rule through the runtime's grant edit. Whether the SAVED script is covered by
 * the SAVED grants is the runtime's verdict (`scriptGranted`); while the form
 * differs from the saved agent the control says it is checked when saved.
 */

import { useState, type JSX } from "react";
import { scriptGrantState, type AgentDraft, type AgentRunMode } from "../../domain/agent-editor.js";
import type { AgentView } from "../../domain/agents.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { paletteFor, type ThemeMode, iconSizes, sizeStyle } from "../../ui/theme/tokens.js";
import { Field } from "./agent-form.js";
import { TextField } from "../../ui/primitives/TextField.js";

export function RunModeSwitch({
  mode,
  value,
  disabled,
  onChange
}: {
  mode: ThemeMode;
  value: AgentRunMode;
  disabled: boolean;
  onChange: (next: AgentRunMode) => void;
}): JSX.Element {
  const segments: Array<{ value: AgentRunMode; label: string; title: string }> = [
    {
      value: "agent",
      label: uiText("agents.editor.modeModel"),
      title: uiText("agents.editor.modeModel")
    },
    {
      value: "script",
      label: uiText("agents.editor.modeScript"),
      title: uiText("agents.editor.modeScript")
    }
  ];
  return (
    <SegmentedControl<AgentRunMode>
      mode={mode}
      label={uiText("agents.editor.modeLabel")}
      value={value}
      onChange={(next) => (disabled ? undefined : onChange(next))}
      segments={segments}
    />
  );
}

/** The runtime's grant edit (`editAgentGrants`) for adding the script's rule. */
export type ScriptEditGrants = (
  grants: readonly string[],
  change: { kind: "command"; text: string; add: true }
) => Promise<string[] | { error: string } | null>;

/** Whether the command is allowed unattended, the click that allows it and the runtime's refusal. */
function ScriptGrant({
  mode,
  draft,
  original,
  locked,
  edit,
  editGrants
}: {
  mode: ThemeMode;
  draft: AgentDraft;
  original: AgentView | null;
  locked: boolean;
  edit: (next: Partial<AgentDraft>) => void;
  editGrants: ScriptEditGrants;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  const command = draft.script.trim();
  const state = scriptGrantState(draft, original);
  // Held with the command it was about, so editing the command clears it.
  const [refused, setRefused] = useState<{ command: string; error: string } | null>(null);
  const allow = (): void => {
    setRefused(null);
    void editGrants(draft.grants, { kind: "command", text: command, add: true })
      .catch((): null => null)
      .then((edited) => {
        if (Array.isArray(edited)) edit({ grants: edited });
        else
          setRefused({ command, error: edited?.error ?? uiText("agents.permissions.editFailed") });
      });
  };
  if (command.length === 0) return null;
  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        {state === "allowed" ? (
          <span
            role="status"
            aria-label={uiText("agents.editor.scriptAllowed")}
            title={uiText("agents.editor.scriptAllowed")}
            style={{ color: palette.success }}
          >
            <PhosphorGlyph id="check-circle" size={iconSizes.inline} />
          </span>
        ) : (
          <>
            <span
              style={{
                ...sizeStyle("caption"),
                color: state === "notAllowed" ? palette.warning : palette.inkSecondary
              }}
            >
              {uiText(
                state === "notAllowed"
                  ? "agents.editor.scriptNotAllowed"
                  : "agents.editor.scriptCheckedOnSave"
              )}
            </span>
            <Button mode={mode} size="compact" disabled={locked} onClick={allow}>
              {uiText("agents.editor.scriptAllow")}
            </Button>
          </>
        )}
      </div>
      {refused?.command === command ? <InlineError mode={mode}>{refused.error}</InlineError> : null}
    </>
  );
}

export function ScriptFields({
  mode,
  draft,
  original,
  locked,
  edit,
  editGrants
}: {
  mode: ThemeMode;
  draft: AgentDraft;
  original: AgentView | null;
  locked: boolean;
  edit: (next: Partial<AgentDraft>) => void;
  editGrants: ScriptEditGrants;
}): JSX.Element {
  return (
    <>
      <Field
        mode={mode}
        id="agent-script"
        label={uiText("agents.editor.scriptLabel")}
        hint={uiText("agents.editor.scriptHint")}
      >
        <TextField
          mode={mode}
          fluid
          mono
          id="agent-script"
          value={draft.script}
          disabled={locked}
          spellCheck={false}
          onChange={(event) => edit({ script: event.target.value })}
        />
      </Field>
      <ScriptGrant
        mode={mode}
        draft={draft}
        original={original}
        locked={locked}
        edit={edit}
        editGrants={editGrants}
      />
    </>
  );
}
