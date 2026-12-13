/**
 * The trigger sheet: groups of kind tiles on the left (you start it · time ·
 * when something happens), the chosen kind's details on the right. v1 kinds
 * only — a schedule and a new file in a folder; "@ in chat" is always on and
 * static. Later kinds are not drawn at all, not shown disabled. The runtime
 * validates, words and plans (`previewAgentTrigger`, asked after a pause in
 * typing); the sheet only builds the trigger entry.
 */

import { SearchField } from "../../ui/primitives/TextField.js";
import { useState, type JSX, type KeyboardEvent } from "react";
import type { AgentEditorServices } from "../../app/use-agent-editor-services.js";
import type { TriggerPreviewView } from "../../domain/agent-dry-run.js";
import type { AgentTrigger } from "../../domain/agents.js";
import { triggerLabel } from "../../domain/agent-triggers.js";
import { formatLocale } from "../../domain/ui-locale.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  lineHeights,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import {
  initialForm,
  needsRuntimeCheck,
  triggerFromForm,
  type SheetForm,
  type TriggerSheetKind
} from "./agent-trigger-form.js";
import { CronDetail, FolderDetail, OnceDetail, ScheduleDetail } from "./AgentTriggerDetails.js";
import { useDebouncedAsync } from "./use-debounced-async.js";

export { triggerFromForm, type SheetForm, type TriggerSheetKind };

export interface AgentTriggerSheetProps {
  mode: ThemeMode;
  agentTitle: string;
  /** The entry being edited; null starts a new one of `kind`. */
  trigger: AgentTrigger | null;
  kind: TriggerSheetKind;
  /** Native folder picker (the shell's); resolves to the absolute path, null when cancelled. */
  onPickFolder: () => Promise<string | null>;
  /** The runtime's validation, wording and next runs of a trigger entry. */
  previewTrigger: AgentEditorServices["previewTrigger"];
  onSave: (trigger: AgentTrigger) => void;
  onClose: () => void;
}

interface Tile {
  id: "mention" | TriggerSheetKind;
  group: "start" | "time" | "event";
  title: string;
  caption: string;
}

function tiles(): Tile[] {
  return [
    {
      id: "mention",
      group: "start",
      title: uiText("agents.trigger.tileMention"),
      caption: uiText("agents.trigger.tileMentionCaption")
    },
    {
      id: "schedule",
      group: "time",
      title: uiText("agents.trigger.kindSchedule"),
      caption: uiText("agents.trigger.tileScheduleCaption")
    },
    {
      id: "once",
      group: "time",
      title: uiText("agents.trigger.kindOnce"),
      caption: uiText("agents.trigger.tileOnceCaption")
    },
    {
      id: "cron",
      group: "time",
      title: uiText("agents.trigger.kindCron"),
      caption: uiText("agents.trigger.tileCronCaption")
    },
    {
      id: "folder",
      group: "event",
      title: uiText("agents.trigger.tileFolder"),
      caption: uiText("agents.trigger.tileFolderCaption")
    }
  ];
}

/** What the runtime said about the entry the form builds. */
export interface TriggerCheck {
  /** The entry may be saved. */
  ok: boolean;
  /** The line under the details: the runtime's wording, else what is wrong or missing. */
  text: string;
  /** The line is a problem. */
  problem: boolean;
  /** ISO times of the next runs. */
  next: readonly string[];
}

/** The sheet's verdict on `built` given the runtime's `preview` (null: not answered yet or unreachable). */
export function checkTrigger(
  form: SheetForm,
  built: AgentTrigger | null,
  preview: TriggerPreviewView | null,
  pending: boolean
): TriggerCheck {
  const none = { next: [] as string[] };
  if (!built)
    return { ok: false, text: uiText("agents.trigger.incomplete"), problem: false, ...none };
  const checked = needsRuntimeCheck(form.kind);
  if (pending) {
    return { ok: !checked, text: triggerLabel(built), problem: false, ...none };
  }
  if (!preview) {
    return {
      ok: !checked,
      text: checked ? uiText("agents.trigger.previewFailed") : triggerLabel(built),
      problem: checked,
      ...none
    };
  }
  if (!preview.valid) {
    return {
      ok: false,
      text: preview.error ?? uiText("agents.trigger.invalid"),
      problem: true,
      ...none
    };
  }
  const text = preview.summary || triggerLabel(built);
  if (checked && preview.next.length === 0) {
    return {
      ok: false,
      text: uiText("agents.trigger.noUpcoming", { when: text }),
      problem: true,
      ...none
    };
  }
  return { ok: true, text, problem: false, next: preview.next };
}

const nextFormat = new Intl.DateTimeFormat(formatLocale, {
  dateStyle: "medium",
  timeStyle: "short"
});

function NextRuns({
  mode,
  next
}: {
  mode: ThemeMode;
  next: readonly string[];
}): JSX.Element | null {
  const palette = paletteFor(mode);
  if (next.length === 0) return null;
  return (
    <div
      style={{
        display: "grid",
        gap: 2,
        padding: "0 4px",
        ...sizeStyle("caption"),
        color: palette.inkMuted
      }}
    >
      <span>{uiText("agents.trigger.nextRuns")}</span>
      <ul style={{ margin: 0, paddingInlineStart: 16 }}>
        {next.map((iso) => {
          const at = new Date(iso);
          return <li key={iso}>{Number.isNaN(at.getTime()) ? iso : nextFormat.format(at)}</li>;
        })}
      </ul>
    </div>
  );
}

function groupLabel(group: Tile["group"]): string {
  return uiText(`agents.trigger.group.${group}`);
}

/** Arrow keys, Home and End move the choice (and the focus) among the choosable tiles. */
function moveChoice(
  event: KeyboardEvent<HTMLDivElement>,
  choosable: readonly Tile[],
  selected: TriggerSheetKind,
  onSelect: (kind: TriggerSheetKind) => void
): void {
  const at = choosable.findIndex((tile) => tile.id === selected);
  const last = choosable.length - 1;
  const target =
    event.key === "ArrowDown" || event.key === "ArrowRight"
      ? (at + 1) % choosable.length
      : event.key === "ArrowUp" || event.key === "ArrowLeft"
        ? (at - 1 + choosable.length) % choosable.length
        : event.key === "Home"
          ? 0
          : event.key === "End"
            ? last
            : null;
  const next = target === null ? undefined : choosable[target];
  if (!next || next.id === "mention") return;
  event.preventDefault();
  onSelect(next.id);
  event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')[target ?? 0]?.focus();
}

function TileGrid({
  mode,
  shown,
  selected,
  onSelect
}: {
  mode: ThemeMode;
  shown: readonly Tile[];
  selected: TriggerSheetKind;
  onSelect: (kind: TriggerSheetKind) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const groups = (["start", "time", "event"] as const).filter((group) =>
    shown.some((tile) => tile.group === group)
  );
  const choosable = shown.filter((tile) => tile.id !== "mention");
  // The chosen tile is the way in; when the search hides it, the first one shown is.
  const entry = choosable.some((tile) => tile.id === selected) ? selected : choosable[0]?.id;
  return (
    <div
      role="radiogroup"
      aria-label={uiText("agents.trigger.kinds")}
      onKeyDown={(event) => moveChoice(event, choosable, selected, onSelect)}
      style={{ display: "grid", gap: 12, alignContent: "start" }}
    >
      {groups.map((group) => (
        <section key={group} aria-label={groupLabel(group)} style={{ display: "grid", gap: 8 }}>
          <h3
            style={{
              margin: 0,
              padding: "0 4px",
              ...sizeStyle("body", "medium"),
              lineHeight: lineHeights.heading,
              color: palette.inkSecondary
            }}
          >
            {groupLabel(group)}
          </h3>
          <div
            style={{
              display: "grid",
              borderRadius: radii.card,
              background: palette.panelBackground,
              boxShadow: `inset 0 0 0 1px ${withAlpha(palette.borderSoft, 0.82)}`,
              overflow: "hidden"
            }}
          >
            {shown
              .filter((tile) => tile.group === group)
              .map((tile, offset) => {
                const on = tile.id === selected;
                const tileStyle = {
                  display: "grid",
                  gap: 2,
                  padding: "10px 16px",
                  textAlign: "start",
                  border: 0,
                  borderTop: offset > 0 ? `1px solid ${withAlpha(palette.borderSoft, 0.75)}` : 0,
                  background: on ? withAlpha(palette.accent, 0.12) : "transparent",
                  color: palette.ink
                } as const;
                const text = (
                  <>
                    <strong style={{ ...sizeStyle("body", "medium") }}>
                      {on ? <PhosphorGlyph id="check" size={iconSizes.inline} /> : null}{" "}
                      {tile.title}
                    </strong>
                    <span style={{ ...sizeStyle("bodySmall"), color: palette.inkSecondary }}>
                      {tile.caption}
                    </span>
                  </>
                );
                // "@ in a chat" is always on: shown, never a choice.
                if (tile.id === "mention") {
                  return (
                    <div key={tile.id} style={tileStyle}>
                      {text}
                    </div>
                  );
                }
                const kind = tile.id;
                return (
                  <button
                    key={tile.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    tabIndex={tile.id === entry ? 0 : -1}
                    onClick={() => onSelect(kind)}
                    style={tileStyle}
                  >
                    {text}
                  </button>
                );
              })}
          </div>
        </section>
      ))}
    </div>
  );
}

export function AgentTriggerSheet(props: AgentTriggerSheetProps): JSX.Element {
  const { mode, trigger, kind, onSave, onClose } = props;
  const palette = paletteFor(mode);
  const [form, setForm] = useState<SheetForm>(() => initialForm(trigger, kind));
  const [query, setQuery] = useState("");
  const built = triggerFromForm(form);
  const answer = useDebouncedAsync(built ? JSON.stringify(built) : null, async () =>
    built ? props.previewTrigger(built) : null
  );
  const check = checkTrigger(form, built, answer.value, answer.pending);
  const patch = (next: Partial<SheetForm>): void => setForm((prev) => ({ ...prev, ...next }));
  const needle = query.trim().toLowerCase();
  const shown = tiles().filter(
    (tile) => !needle || `${tile.title} ${tile.caption}`.toLowerCase().includes(needle)
  );

  return (
    <Dialog
      mode={mode}
      title={uiText("agents.trigger.sheetTitle", { name: props.agentTitle })}
      subtitle={uiText("agents.trigger.sheetSubtitle")}
      glyph="lightning"
      onClose={onClose}
      width={780}
      footer={
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Button mode={mode} onClick={onClose}>
            {uiText("agents.cancel")}
          </Button>
          <Button
            mode={mode}
            variant="primary"
            disabled={built === null || !check.ok}
            onClick={() => built && check.ok && onSave(built)}
          >
            {uiText("agents.trigger.save")}
          </Button>
        </div>
      }
    >
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "240px minmax(0, 1fr)",
          gap: 16,
          padding: 16
        }}
      >
        <div style={{ display: "grid", gap: 12, alignContent: "start" }}>
          <SearchField
            mode={mode}
            fluid
            onClear={() => setQuery("")}
            aria-label={uiText("agents.trigger.search")}
            placeholder={uiText("agents.trigger.search")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <TileGrid
            mode={mode}
            shown={shown}
            selected={form.kind}
            onSelect={(next) => patch({ kind: next })}
          />
        </div>
        <div style={{ display: "grid", gap: 14, alignContent: "start", minWidth: 0 }}>
          {form.kind === "schedule" ? (
            <ScheduleDetail mode={mode} form={form} patch={patch} />
          ) : form.kind === "once" ? (
            <OnceDetail mode={mode} form={form} patch={patch} />
          ) : form.kind === "cron" ? (
            <CronDetail mode={mode} form={form} patch={patch} invalid={check.problem} />
          ) : (
            <FolderDetail mode={mode} form={form} patch={patch} onPickFolder={props.onPickFolder} />
          )}
          <p
            role={check.problem ? "alert" : "status"}
            style={{
              margin: 0,
              padding: "0 4px",
              ...sizeStyle("caption"),
              color: check.problem ? palette.danger : palette.inkMuted
            }}
          >
            {check.text}
          </p>
          <NextRuns mode={mode} next={check.next} />
        </div>
      </div>
    </Dialog>
  );
}
