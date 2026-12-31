/**
 * The trigger sheet: groups of kind tiles on the left (you start it · time ·
 * when something happens), the chosen kind's details on the right. "@ in chat" is
 * always on and static. Pull requests belong to a code project, so only there
 * is their tile drawn; it is not shown disabled elsewhere. The runtime
 * validates, words and plans (`previewAgentTrigger`, asked after a pause in
 * typing); the sheet only builds the trigger entry.
 */

import { SearchField } from "../../ui/primitives/TextField.js";
import { useState, type JSX } from "react";
import type { AgentEditorServices } from "../../app/use-agent-editor-services.js";
import type { TriggerPreviewView } from "../../domain/agent-dry-run.js";
import type { AgentTrigger } from "../../domain/agents.js";
import { triggerLabel } from "../../domain/agent-triggers.js";
import { formatLocale } from "../../domain/ui-locale.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import {
  initialForm,
  needsRuntimeCheck,
  triggerFromForm,
  type SheetForm,
  type TriggerSheetKind
} from "./agent-trigger-form.js";
import { TriggerDetail } from "./AgentTriggerDetails.js";
import { TileGrid, tiles } from "./AgentTriggerTiles.js";
import { useDebouncedAsync } from "./use-debounced-async.js";

export { triggerFromForm, type SheetForm, type TriggerSheetKind };

export interface AgentTriggerSheetProps {
  mode: ThemeMode;
  agentTitle: string;
  /** The entry being edited; null starts a new one of `kind`. */
  trigger: AgentTrigger | null;
  kind: TriggerSheetKind;
  /** The Code tab: its project may have pull requests to watch. */
  codeInFront: boolean;
  /** Native folder picker (the shell's); resolves to the absolute path, null when cancelled. */
  onPickFolder: () => Promise<string | null>;
  /** The runtime's validation, wording and next runs of a trigger entry. */
  previewTrigger: AgentEditorServices["previewTrigger"];
  onSave: (trigger: AgentTrigger) => void;
  onClose: () => void;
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
  const shown = tiles(props.codeInFront).filter(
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
          <TriggerDetail
            mode={mode}
            form={form}
            patch={patch}
            invalid={check.problem}
            onPickFolder={props.onPickFolder}
          />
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
