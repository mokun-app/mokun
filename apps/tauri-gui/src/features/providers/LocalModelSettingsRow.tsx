/** The rows of Settings › Providers › Mokun: a model on this computer, a download, and what the engine is doing. */

import { useRef, useState, type JSX } from "react";
import type { LocalDownloadRow, LocalModelRow } from "@mokun/runtime/ipc/browser";
import type { ModelChoiceRef } from "../../domain/unavailable-models.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { PopupMenuButton } from "../../ui/primitives/PopupMenuButton.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { Switch } from "../../ui/primitives/Switch.js";
import {
  fontStacks,
  iconSizes,
  paletteFor,
  sizeStyle,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { LOCAL_ENGINE_PROVIDER, isCustomized } from "../local-models/local-model-actions.js";
import { engineStateLine, type EngineStateLine } from "../local-models/local-model-offer.js";
import { modelFacts } from "../local-models/local-model-text.js";
import { LocalDownloadControls } from "../local-models/LocalDownloadControls.js";
import { DownloadProgress, FitLabel, StateDot } from "../local-models/LocalModelParts.js";
import { ModelMakerLogo } from "../local-models/ModelMakerLogo.js";
import type { LocalModels } from "../local-models/use-local-models.js";
import { SettingsAccentLink } from "../settings/settings-controls.js";
import { InUseOffPopover } from "./InUseOffPopover.js";
import type { EnabledModel, SettingsRecord } from "./provider-settings-model.js";
import { turnOffPlan } from "./provider-switch-plan.js";

/** About eight lines; the rest scrolls.
 * @provenance design */
const LOG_HEIGHT = 140;

function EngineLog({ mode, log }: { mode: ThemeMode; log: string }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <pre
      tabIndex={0}
      aria-label={uiText("localModels.page.log")}
      style={{
        ...sizeStyle("monoCaption"),
        fontFamily: fontStacks.mono,
        flexBasis: "100%",
        margin: "6px 0 0",
        maxHeight: LOG_HEIGHT,
        overflow: "auto",
        whiteSpace: "pre-wrap",
        overflowWrap: "anywhere",
        userSelect: "text",
        color: palette.inkSecondary
      }}
    >
      {log}
    </pre>
  );
}

/** What the engine is doing with a model, and the way to free its memory or to see why it failed. */
export function EngineState({
  mode,
  local,
  line
}: {
  mode: ThemeMode;
  local: LocalModels;
  line: EngineStateLine;
}): JSX.Element {
  const palette = paletteFor(mode);
  const failed = line.tone === "failed";
  const [log, setLog] = useState<string | null>(null);
  const showLog = (): void => {
    if (log !== null) return setLog(null);
    void local.actions
      .log()
      .then(setLog)
      .catch(() => undefined);
  };
  return (
    <span
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        columnGap: 6,
        ...sizeStyle("bodySmall"),
        color: failed ? palette.danger : palette.inkSecondary
      }}
    >
      <span style={{ display: "flex", alignItems: "baseline", gap: 6, minWidth: 0 }}>
        {line.tone === "working" ? (
          <Spinner />
        ) : (
          <StateDot mode={mode} tone={failed ? "danger" : "success"} />
        )}
        <span role="status">{line.text}</span>
      </span>
      {line.tone === "ready" ? (
        <span title={uiText("localModels.page.unloadHelp")}>
          <SettingsAccentLink
            mode={mode}
            label={uiText("localModels.page.unload")}
            disabled={local.busyId !== null}
            onClick={local.unload}
          />
        </span>
      ) : null}
      {line.hasLog ? (
        <SettingsAccentLink
          mode={mode}
          label={uiText(log === null ? "localModels.page.showLog" : "localModels.page.hideLog")}
          onClick={showLog}
        />
      ) : null}
      {line.hasLog && log !== null ? <EngineLog mode={mode} log={log} /> : null}
    </span>
  );
}

export function LocalDownloadSettingsRow({
  mode,
  local,
  download
}: {
  mode: ThemeMode;
  local: LocalModels;
  download: LocalDownloadRow;
}): JSX.Element {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
      <ModelMakerLogo
        mode={mode}
        maker={download.maker}
        model={download.name}
        makers={local.makers}
      />
      <div style={{ flex: 1, minWidth: 0 }}>
        <span style={{ ...sizeStyle("body", "medium"), color: paletteFor(mode).ink }}>
          {download.name}
        </span>
        <DownloadProgress mode={mode} download={download} />
      </div>
      <LocalDownloadControls mode={mode} download={download} local={local} />
    </div>
  );
}

export interface LocalModelSettingsRowProps {
  mode: ThemeMode;
  local: LocalModels;
  settings: SettingsRecord | null;
  checked: ReadonlyArray<EnabledModel>;
  choices: ReadonlyArray<ModelChoiceRef>;
  live: { provider: string; model: string | null };
  onToggle: (model: string) => void;
}

type RowAction = "customize" | "show" | "delete";

function MoreMenu({
  mode,
  model,
  onSelect
}: {
  mode: ThemeMode;
  model: LocalModelRow;
  onSelect: (action: RowAction) => void;
}): JSX.Element {
  return (
    <PopupMenuButton<RowAction>
      mode={mode}
      variant="plain"
      align="end"
      ariaLabel={uiText("localModels.page.moreFor", { model: model.name })}
      value={null}
      options={[
        {
          value: "customize",
          label: uiText("localModels.customize.open"),
          glyph: "sliders-horizontal"
        },
        { value: "show", label: uiText("localModels.page.showFile"), glyph: "folder" },
        ...(model.source === "own"
          ? [
              {
                value: "delete" as const,
                label: uiText("localModels.page.delete"),
                glyph: "trash"
              }
            ]
          : [])
      ]}
      onSelect={onSelect}
      trigger={<PhosphorGlyph id="dots-three" size={iconSizes.toolbar} />}
    />
  );
}

/** Whether the model is in the chat menu; turning off the one in use asks first. */
function MenuSwitch({
  model,
  ...props
}: LocalModelSettingsRowProps & { model: LocalModelRow }): JSX.Element {
  const { mode } = props;
  const [asking, setAsking] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const on = props.checked.some(
    (entry) => entry.provider === LOCAL_ENGINE_PROVIDER && entry.model === model.id
  );
  const plan = turnOffPlan(
    { provider: LOCAL_ENGINE_PROVIDER, model: model.id },
    props.live,
    props.choices
  );
  return (
    <>
      <span
        ref={anchor}
        style={{ display: "inline-flex" }}
        title={uiText("localModels.page.showInMenu")}
      >
        <Switch
          mode={mode}
          size="small"
          checked={on}
          disabled={on && plan.kind === "only"}
          label={uiText("localModels.page.inMenu", { model: model.name })}
          onToggle={() =>
            on && plan.kind === "switch" ? setAsking(true) : props.onToggle(model.id)
          }
        />
      </span>
      {asking && plan.kind === "switch" ? (
        <InUseOffPopover
          mode={mode}
          successor={plan.successor}
          anchorRef={anchor}
          onKeep={() => setAsking(false)}
          onTurnOff={() => {
            setAsking(false);
            props.onToggle(model.id);
          }}
        />
      ) : null}
    </>
  );
}

export function LocalModelSettingsRow({
  model,
  onDelete,
  onCustomize,
  ...props
}: LocalModelSettingsRowProps & {
  model: LocalModelRow;
  onDelete: () => void;
  onCustomize: () => void;
}): JSX.Element {
  const { mode, local, live } = props;
  const palette = paletteFor(mode);
  const inChat = live.provider === LOCAL_ENGINE_PROVIDER && live.model === model.id;
  const state =
    local.status?.model === model.id ? engineStateLine(local.status, local.library) : null;
  return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 12 }}>
      <ModelMakerLogo mode={mode} maker={model.maker} model={model.name} makers={local.makers} />
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        <span style={{ display: "flex", alignItems: "baseline", flexWrap: "wrap", columnGap: 8 }}>
          <span style={{ ...sizeStyle("body", "medium"), color: palette.ink }}>{model.name}</span>
          {inChat ? (
            <span style={{ ...sizeStyle("caption", "semibold"), color: palette.accent }}>
              {uiText("providers.row.inChat")}
            </span>
          ) : null}
        </span>
        {state ? (
          <EngineState mode={mode} local={local} line={state} />
        ) : (
          <span style={{ ...sizeStyle("bodySmall"), color: palette.inkSecondary }}>
            {modelFacts(model, isCustomized(props.settings, model.id))}
          </span>
        )}
      </div>
      {model.fit === "tooLarge" ? <FitLabel mode={mode} fit="tooLarge" /> : null}
      <MenuSwitch {...props} model={model} />
      <MoreMenu
        mode={mode}
        model={model}
        onSelect={(action) =>
          action === "delete"
            ? onDelete()
            : action === "show"
              ? local.showFile(model)
              : onCustomize()
        }
      />
    </div>
  );
}
