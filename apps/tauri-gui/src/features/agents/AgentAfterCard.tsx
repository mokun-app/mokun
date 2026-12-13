/**
 * "When it finishes": who is told about a run (notify mode), whether every run
 * lands in one chat (`session: same`) and whether the answer is also saved as
 * a file in the library (`deliver: [file]`, with a link to the last one). Each
 * is a view over the draft: props in, `edit` patches out.
 */

import type { JSX } from "react";
import { shownNotifyMode } from "../../domain/agent-editor.js";
import { libraryFileName } from "../../domain/agent-inbox.js";
import type { AgentNotifyMode } from "../../domain/agents.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { SettingsPaneCard, SettingsRow } from "../../ui/primitives/SettingsPaneCard.js";
import {
  SettingsNote,
  SettingsPickerRow,
  SettingsToggleRow
} from "../settings/settings-controls.js";
import type { CardProps } from "./AgentEditorCards.js";

const NOTIFY_MODES: readonly AgentNotifyMode[] = ["always", "when_result", "never"];

/** A never-saved agent without a pick has no mode yet: the runtime sets it on save. */
const NOTIFY_OPTIONS: readonly (AgentNotifyMode | "default")[] = ["default", ...NOTIFY_MODES];

export function AfterCard({
  mode,
  draft,
  edit,
  locked,
  savedNotify,
  lastFile,
  onOpenLibrary
}: CardProps & {
  /** The saved agent's effective notify mode, when it has one. */
  savedNotify?: AgentNotifyMode | undefined;
  /** Library ref of the file the latest delivered run wrote. */
  lastFile?: string | undefined;
  onOpenLibrary?: (() => void) | undefined;
}): JSX.Element {
  const shown = shownNotifyMode(draft, savedNotify);
  return (
    <SettingsPaneCard mode={mode} title={uiText("agents.editor.after")}>
      <SettingsPickerRow<AgentNotifyMode | "default">
        mode={mode}
        label={uiText("agents.notify.label")}
        detail={<span role="status">{uiText(`agents.notify.explain.${shown}`)}</span>}
        value={shown}
        disabled={locked}
        options={(shown === "default" ? NOTIFY_OPTIONS : NOTIFY_MODES).map((value) => ({
          value,
          label: uiText(`agents.notify.${value}`)
        }))}
        onChange={(notifyMode) => {
          if (notifyMode !== "default") edit({ notifyMode });
        }}
      />
      <SettingsNote mode={mode}>{uiText("agents.notify.note")}</SettingsNote>
      <SettingsToggleRow
        mode={mode}
        label={uiText("agents.editor.sameChat")}
        detail={uiText("agents.editor.sameChatHint")}
        checked={draft.session === "same"}
        disabled={locked}
        onChange={(on) => edit({ session: on ? "same" : "new" })}
      />
      <SettingsToggleRow
        mode={mode}
        label={uiText("agents.editor.deliverFile")}
        detail={uiText("agents.editor.deliverFileHint")}
        checked={draft.deliverFile}
        disabled={locked}
        onChange={(on) => edit({ deliverFile: on })}
      />
      {draft.deliverFile && lastFile ? (
        <SettingsRow
          mode={mode}
          title={uiText("agents.editor.lastFile", { file: libraryFileName(lastFile) })}
        >
          {onOpenLibrary ? (
            <Button mode={mode} size="compact" onClick={onOpenLibrary}>
              {uiText("agents.editor.openLibrary")}
            </Button>
          ) : null}
        </SettingsRow>
      ) : null}
    </SettingsPaneCard>
  );
}
