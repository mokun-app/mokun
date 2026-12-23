/**
 * Settings › Providers › Mokun: the engine Mokun brings along. Its models and
 * their downloads, what the loaded one takes of the memory, and where the
 * files are kept.
 */

import { useRef, useState, type JSX } from "react";
import type { LocalDownloadRow, LocalModelRow } from "@mokun/runtime/ipc/browser";
import type { ModelChoiceRef } from "../../domain/unavailable-models.js";
import { uiText } from "../../i18n/ui-text.js";
import { useConfirmAlert } from "../../ui/primitives/AlertDialog.js";
import { Button } from "../../ui/primitives/Button.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { PopupMenuButton } from "../../ui/primitives/PopupMenuButton.js";
import { SettingsPaneCard, SettingsRow } from "../../ui/primitives/SettingsPaneCard.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { Switch } from "../../ui/primitives/Switch.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { iconSizes, paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { FindModelsDialog } from "../local-models/FindModelsDialog.js";
import {
  LOCAL_ENGINE_NAME,
  LOCAL_ENGINE_PROVIDER,
  isCustomized,
  usesOtherAppsModels
} from "../local-models/local-model-actions.js";
import { engineStateLine } from "../local-models/local-model-offer.js";
import {
  alsoUseText,
  diskSize,
  modelFacts,
  noSecondCopyText,
  placeText
} from "../local-models/local-model-text.js";
import { LocalDownloadControls } from "../local-models/LocalDownloadControls.js";
import { LocalModelOfferCard } from "../local-models/LocalModelOfferCard.js";
import { DownloadProgress, FitLabel, StateDot } from "../local-models/LocalModelParts.js";
import { LocalModelSetupPage } from "../local-models/LocalModelSetupPage.js";
import type { LocalModels } from "../local-models/use-local-models.js";
import { SettingsToggleRow } from "../settings/settings-controls.js";
import { FasterEngineNotice } from "./FasterEngineNotice.js";
import { InUseOffPopover } from "./InUseOffPopover.js";
import { LocalEngineExpertSettings } from "./LocalEngineExpertSettings.js";
import { ProviderTitle } from "./ProviderDetailHeader.js";
import type { EnabledModel, SettingsRecord } from "./provider-settings-model.js";
import { turnOffPlan } from "./provider-switch-plan.js";

export interface LocalEngineDetailProps {
  mode: ThemeMode;
  local: LocalModels;
  settings: SettingsRecord | null;
  checked: ReadonlyArray<EnabledModel>;
  choices: ReadonlyArray<ModelChoiceRef>;
  live: { provider: string; model: string | null };
  onToggle: (model: string) => void;
}

/** What the engine does right now; nothing while no model is loaded. */
function EngineState({ mode, local }: { mode: ThemeMode; local: LocalModels }): JSX.Element | null {
  const palette = paletteFor(mode);
  const line = engineStateLine(local.status, local.library);
  if (!line) return null;
  const failed = line.tone === "failed";
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      {line.tone === "working" ? (
        <Spinner />
      ) : (
        <StateDot mode={mode} tone={failed ? "danger" : "success"} />
      )}
      <span
        role="status"
        style={{
          flex: 1,
          ...sizeStyle("body", "medium"),
          color: failed ? palette.danger : palette.inkSecondary
        }}
      >
        {line.text}
      </span>
      {line.tone === "ready" ? (
        <Button
          mode={mode}
          size="compact"
          title={uiText("localModels.page.unloadHelp")}
          disabled={local.busyId !== null}
          onClick={local.unload}
        >
          {uiText("localModels.page.unload")}
        </Button>
      ) : null}
    </div>
  );
}

function DownloadRow({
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

function ModelRow({
  model,
  onDelete,
  onCustomize,
  ...props
}: LocalEngineDetailProps & {
  model: LocalModelRow;
  onDelete: () => void;
  onCustomize: () => void;
}): JSX.Element {
  const { mode, live } = props;
  const [asking, setAsking] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const on = props.checked.some(
    (entry) => entry.provider === LOCAL_ENGINE_PROVIDER && entry.model === model.id
  );
  const plan = turnOffPlan(
    { provider: LOCAL_ENGINE_PROVIDER, model: model.id },
    live,
    props.choices
  );
  const inChat = live.provider === LOCAL_ENGINE_PROVIDER && live.model === model.id;
  return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 12 }}>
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
      <div style={{ flex: 1, minWidth: 0 }}>
        <SettingsRow
          mode={mode}
          title={model.name}
          detail={modelFacts(model, isCustomized(props.settings, model.id))}
        >
          {model.fit === "tooLarge" ? <FitLabel mode={mode} fit="tooLarge" /> : null}
          {inChat ? (
            <span style={{ ...sizeStyle("caption", "semibold"), color: paletteFor(mode).accent }}>
              {uiText("providers.row.inChat")}
            </span>
          ) : null}
          <PopupMenuButton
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
              ...(model.source === "own"
                ? [{ value: "delete", label: uiText("localModels.page.delete"), glyph: "trash" }]
                : [])
            ]}
            onSelect={(action) => (action === "delete" ? onDelete() : onCustomize())}
            trigger={<PhosphorGlyph id="dots-three" size={iconSizes.toolbar} />}
          />
        </SettingsRow>
      </div>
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
    </div>
  );
}

function ModelsSection(
  props: LocalEngineDetailProps & { onFind: () => void; onCustomize: (id: string) => void }
): JSX.Element {
  const { mode, local } = props;
  const confirm = useConfirmAlert(mode);
  const models = local.library?.models ?? [];
  const used = models.reduce((sum, model) => sum + model.sizeBytes, 0);
  const find = (
    <Button mode={mode} size="compact" onClick={props.onFind}>
      {uiText("localModels.findModelsMore")}
    </Button>
  );
  const askDelete = (model: LocalModelRow): void =>
    confirm.ask({
      actionId: "localModel.delete",
      title: uiText("localModels.page.deleteTitle", { model: model.name }),
      message: uiText("localModels.page.deleteMessage", { size: diskSize(model.sizeBytes) }),
      confirmLabel: uiText("localModels.page.deleteConfirm"),
      onConfirm: () => local.remove(model.id)
    });
  return (
    <>
      <SettingsPaneCard
        mode={mode}
        title={uiText("localModels.models")}
        accessory={
          models.length > 0 ? (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 12 }}>
              <span style={{ ...sizeStyle("caption"), color: paletteFor(mode).inkMuted }}>
                {diskSize(used)}
              </span>
              {find}
            </span>
          ) : undefined
        }
      >
        {/* Without a model the offer above already shows the download. */}
        {models.length > 0
          ? local.status?.downloads.map((download) => (
              <DownloadRow key={download.id} mode={mode} local={local} download={download} />
            ))
          : null}
        {models.map((model) => (
          <ModelRow
            key={model.id}
            {...props}
            model={model}
            onDelete={() => askDelete(model)}
            onCustomize={() => props.onCustomize(model.id)}
          />
        ))}
        {models.length === 0 ? (
          <SettingsRow mode={mode} title={uiText("localModels.find.search")}>
            {find}
          </SettingsRow>
        ) : null}
        {local.error && models.length > 0 ? (
          <InlineError mode={mode} size="body">
            {local.error}
          </InlineError>
        ) : null}
      </SettingsPaneCard>
      {confirm.element}
    </>
  );
}

function FolderSection({
  mode,
  local,
  settings
}: Pick<LocalEngineDetailProps, "mode" | "local" | "settings">): JSX.Element | null {
  const { library } = local;
  if (!library) return null;
  const busy = local.busyId !== null;
  return (
    <SettingsPaneCard mode={mode} title={uiText("localModels.page.where")}>
      <SettingsRow
        mode={mode}
        title={uiText("localModels.page.folder")}
        detail={placeText(library.folder)}
        help={library.folder.path}
      >
        {library.folder.chosen ? (
          <ToolbarButton
            mode={mode}
            label={uiText("localModels.page.ownFolder")}
            glyph="arrow-u-up-left"
            disabled={busy}
            onClick={local.useOwnFolder}
          />
        ) : null}
        <Button mode={mode} size="compact" disabled={busy} onClick={local.chooseFolder}>
          {uiText("localModels.page.change")}
        </Button>
      </SettingsRow>
      {library.otherApps.length > 0 ? (
        <SettingsToggleRow
          mode={mode}
          label={alsoUseText(library.otherApps)}
          detail={noSecondCopyText(library.otherApps)}
          checked={usesOtherAppsModels(settings)}
          disabled={busy}
          onChange={local.setUseOtherApps}
        />
      ) : null}
    </SettingsPaneCard>
  );
}

export function LocalEngineDetail(props: LocalEngineDetailProps): JSX.Element {
  const { mode, local, live } = props;
  const [finds, setFinds] = useState(false);
  const [customizing, setCustomizing] = useState<string | null>(null);
  const { library } = local;
  if (customizing) {
    return (
      <LocalModelSetupPage
        key={customizing}
        mode={mode}
        local={local}
        id={customizing}
        onShow={setCustomizing}
      />
    );
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 28, paddingTop: 8 }}>
      <header style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <ProviderTitle
          mode={mode}
          providerId={LOCAL_ENGINE_PROVIDER}
          name={LOCAL_ENGINE_NAME}
          description={uiText("localModels.poweredBy")}
          serves={live.provider === LOCAL_ENGINE_PROVIDER}
        />
        <EngineState mode={mode} local={local} />
      </header>
      {library && library.models.length === 0 ? (
        <LocalModelOfferCard
          mode={mode}
          local={local}
          place="settings"
          onUse={(id) => void local.use(id)}
        />
      ) : null}
      {library ? (
        <>
          <ModelsSection {...props} onFind={() => setFinds(true)} onCustomize={setCustomizing} />
          <FasterEngineNotice mode={mode} local={local} />
          <FolderSection mode={mode} local={local} settings={props.settings} />
          <LocalEngineExpertSettings mode={mode} local={local} />
        </>
      ) : local.loading ? (
        <Spinner size="small" gap={10} label={uiText("localModels.offer.readingModels")} />
      ) : null}
      {finds ? (
        <FindModelsDialog mode={mode} local={local} onClose={() => setFinds(false)} />
      ) : null}
    </div>
  );
}
