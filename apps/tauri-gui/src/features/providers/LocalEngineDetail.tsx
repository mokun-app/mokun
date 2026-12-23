/**
 * Settings › Providers › Mokun: the models on this computer and their
 * downloads. Where the files are kept and which engine runs them is a page of
 * its own behind the last row.
 */

import { useState, type JSX } from "react";
import type { LocalLibraryView, LocalModelRow } from "@mokun/runtime/ipc/browser";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { useConfirmAlert } from "../../ui/primitives/AlertDialog.js";
import { Button } from "../../ui/primitives/Button.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import {
  SettingsCard,
  SettingsPaneCard,
  SettingsRow
} from "../../ui/primitives/SettingsPaneCard.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { iconSizes, paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import { FindModelsDialog } from "../local-models/FindModelsDialog.js";
import { LOCAL_ENGINE_NAME, LOCAL_ENGINE_PROVIDER } from "../local-models/local-model-actions.js";
import { engineStateLine } from "../local-models/local-model-offer.js";
import { diskSize, whereKeptText } from "../local-models/local-model-text.js";
import { LocalModelOfferCard } from "../local-models/LocalModelOfferCard.js";
import { LocalModelSetupPage } from "../local-models/LocalModelSetupPage.js";
import { useMakersOf } from "../local-models/use-model-makers.js";
import { SettingsNote } from "../settings/settings-controls.js";
import { FasterEngineNotice } from "./FasterEngineNotice.js";
import { LocalEngineFoldersPage } from "./LocalEngineFoldersPage.js";
import {
  EngineState,
  LocalDownloadSettingsRow,
  LocalModelSettingsRow,
  type LocalModelSettingsRowProps
} from "./LocalModelSettingsRow.js";
import { ProviderTitle } from "./ProviderDetailHeader.js";
import { switchText, turnOffPlan } from "./provider-switch-plan.js";

function ModelsSection(
  props: LocalModelSettingsRowProps & { onFind: () => void; onCustomize: (id: string) => void }
): JSX.Element {
  const { mode, local } = props;
  const confirm = useConfirmAlert(mode);
  const models = local.library?.models ?? [];
  // Without a model the offer above already shows the first download.
  const downloads = (local.status?.downloads ?? []).slice(models.length > 0 ? 0 : 1);
  const askDelete = (model: LocalModelRow): void => {
    const leaving = { provider: LOCAL_ENGINE_PROVIDER, model: model.id };
    const plan = turnOffPlan(leaving, props.live, props.choices);
    // `owner/repo` came from Hugging Face; a file put here by hand goes by its own name.
    const frees = uiText(
      model.id.includes("/")
        ? "localModels.page.deleteMessage"
        : "localModels.page.deleteOwnFileMessage",
      { size: diskSize(model.sizeBytes) }
    );
    confirm.ask({
      actionId: "localModel.delete",
      title: uiText("localModels.page.deleteTitle", { model: model.name }),
      message: plan.kind === "switch" ? `${frees} ${switchText(plan.successor)}` : frees,
      confirmLabel: uiText("localModels.page.deleteConfirm"),
      onConfirm: () => local.remove(model.id)
    });
  };
  return (
    <>
      <SettingsPaneCard
        mode={mode}
        title={uiText("localModels.models")}
        accessory={
          <Button mode={mode} size="compact" onClick={props.onFind}>
            {uiText("localModels.findModelsMore")}
          </Button>
        }
      >
        {downloads.map((download) => (
          <LocalDownloadSettingsRow
            key={download.id}
            mode={mode}
            local={local}
            download={download}
          />
        ))}
        {models.map((model) => (
          <LocalModelSettingsRow
            key={model.id}
            {...props}
            model={model}
            onDelete={() => askDelete(model)}
            onCustomize={() => props.onCustomize(model.id)}
          />
        ))}
        {models.length === 0 && downloads.length === 0 ? (
          <SettingsNote mode={mode}>{uiText("localModels.page.noModelsYet")}</SettingsNote>
        ) : null}
        {local.error ? (
          <InlineError mode={mode} size="body">
            {local.error}
          </InlineError>
        ) : null}
      </SettingsPaneCard>
      {confirm.element}
    </>
  );
}

/** The way to the folders and the engine, with what is worth knowing without opening it. */
function FoldersRow({
  mode,
  library,
  onOpen
}: {
  mode: ThemeMode;
  library: LocalLibraryView;
  onOpen: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <SettingsCard mode={mode}>
      <button
        type="button"
        onClick={onOpen}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          width: "100%",
          textAlign: "start"
        }}
      >
        <span style={{ display: "inline-flex", color: palette.inkSecondary }}>
          <PhosphorGlyph id="folder" size={iconSizes.control} />
        </span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <SettingsRow
            mode={mode}
            title={uiText("localModels.folders.pageTitle")}
            detail={whereKeptText(library)}
          />
        </span>
        <span style={{ display: "inline-flex", color: palette.inkMuted }}>
          <PhosphorGlyph id="caret-right" size={iconSizes.caption} />
        </span>
      </button>
    </SettingsCard>
  );
}

/** What stands in place of the list. */
type Page = { kind: "setup"; id: string } | { kind: "folders" };

export function LocalEngineDetail(props: LocalModelSettingsRowProps): JSX.Element {
  const { mode, local } = props;
  const [finds, setFinds] = useState(false);
  const [page, setPage] = useState<Page | null>(null);
  const { library, status } = local;
  const models = library?.models ?? [];
  useMakersOf(local.makers, [...models, ...(status?.downloads ?? [])]);
  const showSetup = (id: string | null): void => setPage(id ? { kind: "setup", id } : null);
  if (page?.kind === "setup") {
    return (
      <LocalModelSetupPage
        key={page.id}
        mode={mode}
        local={local}
        id={page.id}
        onShow={showSetup}
      />
    );
  }
  if (page && library) {
    return (
      <LocalEngineFoldersPage
        mode={mode}
        local={local}
        settings={props.settings}
        onBack={() => setPage(null)}
      />
    );
  }
  // The state stands on the model's row; one whose files are gone has none.
  const hasRow = models.some(({ id }) => id === status?.model);
  const stray = hasRow || (!library && local.loading) ? null : engineStateLine(status, library);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 28, paddingTop: 8 }}>
      <header style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <ProviderTitle
          mode={mode}
          providerId={LOCAL_ENGINE_PROVIDER}
          name={LOCAL_ENGINE_NAME}
          description={uiText("localModels.poweredBy")}
          serves={false}
        />
        {stray ? <EngineState mode={mode} local={local} line={stray} /> : null}
      </header>
      {library && models.length === 0 ? (
        <LocalModelOfferCard
          mode={mode}
          local={local}
          place="settings"
          onUse={(id) => void local.use(id)}
        />
      ) : null}
      {library ? (
        <>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <ModelsSection {...props} onFind={() => setFinds(true)} onCustomize={showSetup} />
            <FasterEngineNotice mode={mode} local={local} />
          </div>
          <FoldersRow mode={mode} library={library} onOpen={() => setPage({ kind: "folders" })} />
        </>
      ) : local.loading ? (
        <Spinner size="small" gap={10} label={uiText("localModels.offer.readingModels")} />
      ) : local.loadError ? (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "start", gap: 10 }}>
          <InlineError mode={mode} size="body">
            {local.loadError}
          </InlineError>
          <Button mode={mode} size="compact" onClick={local.prepare}>
            {uiText("localModels.tryAgain")}
          </Button>
        </div>
      ) : null}
      {finds ? (
        <FindModelsDialog mode={mode} local={local} onClose={() => setFinds(false)} />
      ) : null}
    </div>
  );
}
