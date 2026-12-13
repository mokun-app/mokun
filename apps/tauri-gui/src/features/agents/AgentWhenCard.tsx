/**
 * "When it runs": the fixed `@` row (calling an agent in a chat always works),
 * one row per trigger (edit, remove) and the row that adds a schedule or a
 * folder. In the Code tab only the `@` row is left. A view over the draft:
 * props in, `edit` patches out.
 */

import type { CSSProperties, JSX } from "react";
import { triggerKindGlyph } from "../../domain/agent-triggers.js";
import type { AgentTrigger } from "../../domain/agents.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { SettingsPaneCard, SettingsRow } from "../../ui/primitives/SettingsPaneCard.js";
import { paletteFor, type ThemeMode, iconSizes, sizeStyle } from "../../ui/theme/tokens.js";
import { SettingsNote } from "../settings/settings-controls.js";
import type { CardProps } from "./AgentEditorCards.js";
import { AgentKeepRunningNote } from "./AgentKeepRunningNote.js";

const titleButton: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 8,
  padding: 0,
  border: 0,
  background: "transparent",
  color: "inherit",
  font: "inherit",
  textAlign: "start"
};

function TriggerRow({
  mode,
  trigger,
  text,
  spent,
  locked,
  onEdit,
  onRemove
}: {
  mode: ThemeMode;
  trigger: AgentTrigger;
  text: string;
  spent: boolean;
  locked: boolean;
  onEdit: () => void;
  onRemove: () => void;
}): JSX.Element {
  const editable = !locked && !spent && trigger.kind !== "opaque";
  return (
    <SettingsRow
      mode={mode}
      title={
        <button
          type="button"
          disabled={!editable}
          onClick={onEdit}
          style={{ ...titleButton, cursor: "default" }}
        >
          <PhosphorGlyph
            id={spent ? "check-circle" : triggerKindGlyph(trigger)}
            size={iconSizes.control}
          />
          {spent ? uiText("agents.trigger.done", { when: text }) : text}
        </button>
      }
    >
      {editable ? (
        <Button mode={mode} size="compact" onClick={onEdit}>
          {uiText("agents.editor.editTrigger")}
        </Button>
      ) : null}
      <Button
        mode={mode}
        size="compact"
        variant="ghost"
        disabled={locked}
        aria-label={uiText("agents.editor.removeTrigger")}
        onClick={onRemove}
      >
        <PhosphorGlyph id="x" size={iconSizes.inline} />
      </Button>
    </SettingsRow>
  );
}

export function WhenCard({
  mode,
  draft,
  edit,
  locked,
  triggersHidden,
  wording,
  onEditTrigger,
  onAddTrigger
}: CardProps & {
  /** Code tab: schedule and folder triggers are not edited there. */
  triggersHidden: boolean;
  /** A trigger in one line (the runtime's wording). */
  wording: (trigger: AgentTrigger) => string;
  onEditTrigger: (index: number) => void;
  onAddTrigger: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const hasSchedule = draft.triggers.some((trigger) => trigger.kind === "schedule");
  const hasUnattendedTrigger = draft.triggers.some(
    (trigger) => trigger.kind === "schedule" || trigger.kind === "folder"
  );
  return (
    <SettingsPaneCard
      mode={mode}
      title={uiText("agents.editor.when")}
      {...(triggersHidden ? { subtitle: uiText("agents.editor.whenNoteCode") } : {})}
    >
      <SettingsRow
        key="mention"
        mode={mode}
        title={
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <PhosphorGlyph id="chat-circle" size={iconSizes.control} />
            {uiText("agents.editor.mentionRow")}
          </span>
        }
      >
        <span style={{ ...sizeStyle("bodySmall"), color: palette.inkMuted }}>
          {uiText("agents.editor.alwaysOn")}
        </span>
      </SettingsRow>
      {triggersHidden
        ? null
        : draft.triggers.map((trigger, index) => (
            <TriggerRow
              key={`${index}-${wording(trigger)}`}
              mode={mode}
              trigger={trigger}
              text={wording(trigger)}
              spent={draft.spent.includes(trigger)}
              locked={locked}
              onEdit={() => onEditTrigger(index)}
              onRemove={() => edit({ triggers: draft.triggers.filter((_, at) => at !== index) })}
            />
          ))}
      {!triggersHidden && hasSchedule ? (
        <SettingsNote key="sleep" mode={mode}>
          {uiText("agents.editor.catchUp")}
        </SettingsNote>
      ) : null}
      {!triggersHidden && hasUnattendedTrigger ? (
        <div key="keep-running">
          <AgentKeepRunningNote mode={mode} />
        </div>
      ) : null}
      {triggersHidden || locked ? null : (
        <div key="add">
          <Button mode={mode} size="compact" onClick={onAddTrigger}>
            <PhosphorGlyph id="plus" size={iconSizes.inline} /> {uiText("agents.editor.addTrigger")}
          </Button>
        </div>
      )}
    </SettingsPaneCard>
  );
}
