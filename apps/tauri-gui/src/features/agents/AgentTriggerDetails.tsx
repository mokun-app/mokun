/**
 * The trigger sheet's detail pane: the schedule (every / time / hour interval /
 * weekdays), the folder (path from the native picker, file pattern,
 * subfolders) and the pull requests (what starts a run, whose). Props in, patches out; the sheet owns the form.
 */

import { useState, type JSX } from "react";
import {
  AGENT_WEEKDAYS,
  PULL_REQUEST_OCCASIONS,
  type AgentScheduleEvery,
  type PullRequestOccasion
} from "../../domain/agents.js";
import { weekdayName } from "../../domain/agent-triggers.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { SettingsPaneCard, SettingsRow } from "../../ui/primitives/SettingsPaneCard.js";
import { Switch } from "../../ui/primitives/Switch.js";
import { paletteFor, radii, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { SettingsNote } from "../settings/settings-controls.js";
import { Field } from "./agent-form.js";
import { MAX_HOURS, type SheetForm } from "./agent-trigger-form.js";
import { TextField, fieldChromeStyle } from "../../ui/primitives/TextField.js";

/** A glob, not prose: the same in every language. */
const PATTERN_EXAMPLE = "*.pdf";

/** Width of the small value inputs (time, date, hours) in a settings row. @provenance design */
const VALUE_WIDTH = 132;

interface DetailProps {
  mode: ThemeMode;
  form: SheetForm;
  patch: (next: Partial<SheetForm>) => void;
}

function repeatSegments(): Array<{ value: AgentScheduleEvery; label: string; title: string }> {
  const entry = (value: AgentScheduleEvery, label: string) => ({ value, label, title: label });
  return [
    entry("hour", uiText("agents.trigger.repeatHour")),
    entry("day", uiText("agents.trigger.repeatDay")),
    entry("weekday", uiText("agents.trigger.repeatWeekday")),
    entry("week", uiText("agents.trigger.repeatWeek"))
  ];
}

function WeekdayToggles({ mode, form, patch }: DetailProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      role="group"
      aria-label={uiText("agents.trigger.days")}
      style={{ display: "flex", flexWrap: "wrap", gap: 6 }}
    >
      {AGENT_WEEKDAYS.map((day) => {
        const on = form.days.includes(day);
        const days = on ? form.days.filter((entry) => entry !== day) : [...form.days, day];
        return (
          <button
            key={day}
            type="button"
            aria-pressed={on}
            onClick={() => patch({ days })}
            style={{
              minHeight: 28,
              padding: "0 10px",
              borderRadius: radii.toolbarButton,
              ...sizeStyle("caption", "medium"),
              border: `1px solid ${on ? palette.accentFill : palette.borderSoft}`,
              background: on ? palette.panelMuted : "transparent",
              color: on ? palette.accent : palette.inkSecondary
            }}
          >
            {weekdayName(day, "short")}
          </button>
        );
      })}
    </div>
  );
}

/** A time, date or number input in a row's control slot: tabular digits, no native spinner (`.cx-value-input`). */
function valueInput(mode: ThemeMode) {
  return {
    ...fieldChromeStyle(mode),
    width: VALUE_WIDTH,
    fontVariantNumeric: "tabular-nums"
  } as const;
}

/**
 * The rows of a schedule trigger. Each returns an array of keyed cells for the
 * section card the sheet wraps them in (`SettingsPaneCard` flattens arrays).
 */
function ScheduleDetail(props: DetailProps): JSX.Element {
  const { mode, form, patch } = props;
  const input = valueInput(mode);
  return (
    <SettingsPaneCard
      mode={mode}
      title={uiText("agents.trigger.kindSchedule")}
      subtitle={uiText("agents.trigger.scheduleNote")}
    >
      <div key="repeat" style={{ display: "grid", gap: 8 }}>
        <SettingsRow mode={mode} title={uiText("agents.trigger.repeat")} />
        <SegmentedControl<AgentScheduleEvery>
          mode={mode}
          label={uiText("agents.trigger.repeat")}
          value={form.every}
          onChange={(every) => patch({ every })}
          segments={repeatSegments()}
        />
      </div>
      {form.every === "hour" ? (
        <SettingsRow key="hours" mode={mode} title={uiText("agents.trigger.hours")}>
          <input
            id="agent-trigger-hours"
            className="cx-value-input"
            aria-label={uiText("agents.trigger.hours")}
            type="number"
            min={1}
            max={MAX_HOURS}
            step={1}
            value={form.hours}
            onChange={(event) => patch({ hours: Number(event.target.value) })}
            style={input}
          />
        </SettingsRow>
      ) : (
        <SettingsRow key="time" mode={mode} title={uiText("agents.trigger.time")}>
          <input
            id="agent-trigger-time"
            className="cx-value-input"
            aria-label={uiText("agents.trigger.time")}
            type="time"
            value={form.at}
            onChange={(event) => patch({ at: event.target.value })}
            style={input}
          />
        </SettingsRow>
      )}
      {form.every === "week" ? (
        <div key="days">
          <WeekdayToggles {...props} />
        </div>
      ) : null}
    </SettingsPaneCard>
  );
}

function OnceDetail({ mode, form, patch }: DetailProps): JSX.Element {
  const input = valueInput(mode);
  return (
    <SettingsPaneCard mode={mode} title={uiText("agents.trigger.kindOnce")}>
      <SettingsRow key="date" mode={mode} title={uiText("agents.trigger.date")}>
        <input
          id="agent-trigger-date"
          className="cx-value-input"
          aria-label={uiText("agents.trigger.date")}
          type="date"
          value={form.date}
          onChange={(event) => patch({ date: event.target.value })}
          style={input}
        />
      </SettingsRow>
      <SettingsRow key="time" mode={mode} title={uiText("agents.trigger.time")}>
        <input
          id="agent-trigger-once-time"
          className="cx-value-input"
          aria-label={uiText("agents.trigger.time")}
          type="time"
          value={form.at}
          onChange={(event) => patch({ at: event.target.value })}
          style={input}
        />
      </SettingsRow>
    </SettingsPaneCard>
  );
}

/** Five fields, a glob-like grammar: the same in every language. */
const CRON_EXAMPLE = "0 9 * * 1-5";

function CronDetail({
  mode,
  form,
  patch,
  invalid
}: DetailProps & { invalid: boolean }): JSX.Element {
  return (
    <SettingsPaneCard mode={mode} title={uiText("agents.trigger.kindCron")}>
      <Field
        mode={mode}
        id="agent-trigger-cron"
        label={uiText("agents.trigger.cronLabel")}
        hint={uiText("agents.trigger.cronHint")}
        prominent
      >
        <TextField
          mode={mode}
          fluid
          mono
          id="agent-trigger-cron"
          value={form.cron}
          aria-invalid={invalid}
          spellCheck={false}
          placeholder={CRON_EXAMPLE}
          onChange={(event) => patch({ cron: event.target.value })}
        />
      </Field>
    </SettingsPaneCard>
  );
}

function FolderDetail({
  mode,
  form,
  patch,
  onPickFolder
}: DetailProps & { onPickFolder: () => Promise<string | null> }): JSX.Element {
  const [pickError, setPickError] = useState<string | null>(null);
  const pick = (): void => {
    setPickError(null);
    onPickFolder().then(
      (path) => {
        if (path) patch({ path });
      },
      () => setPickError(uiText("agents.trigger.pickFailed"))
    );
  };
  return (
    <SettingsPaneCard
      mode={mode}
      title={uiText("agents.trigger.tileFolder")}
      subtitle={uiText("agents.trigger.folderNote")}
    >
      <Field
        key="folder"
        mode={mode}
        id="agent-trigger-folder"
        label={uiText("agents.trigger.folderLabel")}
        error={pickError}
        prominent
      >
        <div style={{ display: "flex", gap: 8 }}>
          <TextField
            mode={mode}
            fluid
            id="agent-trigger-folder"
            value={form.path}
            onChange={(event) => patch({ path: event.target.value })}
            placeholder={uiText("agents.trigger.folderPlaceholder")}
          />
          <Button mode={mode} onClick={pick}>
            {uiText("agents.trigger.choose")}
          </Button>
        </div>
      </Field>
      <SettingsNote key="access" mode={mode}>
        {uiText("agents.trigger.folderAccess")}
      </SettingsNote>
      <Field
        key="pattern"
        mode={mode}
        id="agent-trigger-pattern"
        label={uiText("agents.trigger.patternLabel")}
        hint={uiText("agents.trigger.patternHint")}
        prominent
      >
        <TextField
          mode={mode}
          fluid
          id="agent-trigger-pattern"
          value={form.pattern}
          onChange={(event) => patch({ pattern: event.target.value })}
          placeholder={PATTERN_EXAMPLE}
        />
      </Field>
      <SettingsRow key="recursive" mode={mode} title={uiText("agents.trigger.recursive")}>
        <Switch
          mode={mode}
          checked={form.recursive}
          label={uiText("agents.trigger.recursive")}
          onToggle={() => patch({ recursive: !form.recursive })}
        />
      </SettingsRow>
      <SettingsNote key="bundle" mode={mode}>
        {uiText("agents.trigger.bundle")}
      </SettingsNote>
    </SettingsPaneCard>
  );
}

function PullRequestDetail({ mode, form, patch }: DetailProps): JSX.Element {
  const toggle = (occasion: PullRequestOccasion): void =>
    patch({
      occasions: form.occasions.includes(occasion)
        ? form.occasions.filter((entry) => entry !== occasion)
        : [...form.occasions, occasion]
    });
  const everyones = uiText("agents.trigger.everyones");
  const onlyMine = uiText("agents.trigger.onlyMine");
  return (
    <SettingsPaneCard
      mode={mode}
      title={uiText("agents.trigger.tilePullRequest")}
      subtitle={uiText("agents.trigger.pullRequestNote")}
    >
      <SettingsRow key="on" mode={mode} title={uiText("agents.trigger.runWhen")} />
      {PULL_REQUEST_OCCASIONS.map((occasion) => {
        const label = uiText(`agents.trigger.occasion.${occasion}`);
        return (
          <SettingsRow key={occasion} mode={mode} title={label}>
            <Switch
              mode={mode}
              checked={form.occasions.includes(occasion)}
              label={label}
              onToggle={() => toggle(occasion)}
            />
          </SettingsRow>
        );
      })}
      <SettingsRow key="whose" mode={mode} title={uiText("agents.trigger.pullRequests")}>
        <SegmentedControl<"all" | "mine">
          mode={mode}
          label={uiText("agents.trigger.pullRequests")}
          scale="settings"
          value={form.mine ? "mine" : "all"}
          onChange={(whose) => patch({ mine: whose === "mine" })}
          segments={[
            { value: "all", label: everyones, title: everyones },
            { value: "mine", label: onlyMine, title: onlyMine }
          ]}
        />
      </SettingsRow>
      <SettingsNote key="limits" mode={mode}>
        {uiText("agents.trigger.pullRequestLimits")}
      </SettingsNote>
    </SettingsPaneCard>
  );
}

/** The details of the kind the form holds. */
export function TriggerDetail({
  mode,
  form,
  patch,
  invalid,
  onPickFolder
}: DetailProps & {
  /** The runtime refused the entry as it is. */
  invalid: boolean;
  onPickFolder: () => Promise<string | null>;
}): JSX.Element {
  switch (form.kind) {
    case "schedule":
      return <ScheduleDetail mode={mode} form={form} patch={patch} />;
    case "once":
      return <OnceDetail mode={mode} form={form} patch={patch} />;
    case "cron":
      return <CronDetail mode={mode} form={form} patch={patch} invalid={invalid} />;
    case "pull_request":
      return <PullRequestDetail mode={mode} form={form} patch={patch} />;
    case "folder":
      return <FolderDetail mode={mode} form={form} patch={patch} onPickFolder={onPickFolder} />;
  }
}
