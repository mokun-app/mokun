/**
 * Settings › Providers — master / detail. The left column lists "All models"
 * and the connected providers in the order they were added; the right shows
 * the selection: a provider's connection and models, or every checked model.
 * Nothing here has a Save button: a valid value is saved as it is made, a
 * model switch at once. With no provider set up the pane is the setup itself;
 * on a narrow pane the two columns become two levels.
 */

import type { JSX, KeyboardEvent } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ConnectedProviderRow } from "../../domain/connected-providers.js";
import type { ProviderCatalogStatusRow } from "../../domain/provider-catalog-status.js";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import type { ModelChoiceRef } from "../../domain/unavailable-models.js";
import type { CredentialBridge } from "../../infrastructure/tauri/credential-bridge.js";
import { useConfirmAlert } from "../../ui/primitives/AlertDialog.js";
import { useElementWidth } from "../../ui/primitives/use-element-width.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { LOCAL_ENGINE_PROVIDER } from "../local-models/local-model-actions.js";
import type { LocalEngineStatus } from "../../domain/local-engine.js";
import { AddProviderSheet } from "./AddProviderSheet.js";
import { useAnnouncer } from "./Announcer.js";
import { ProviderEmptyState } from "./ProviderEmptyState.js";
import { ProviderMasterDetail } from "./ProviderMasterDetail.js";
import { ProviderOffline } from "./ProviderOffline.js";
import { ProviderPaneSkeleton } from "./ProviderPaneSkeleton.js";
import type { ProviderActions, ProviderSettingsActions } from "./provider-actions.js";
import { LocalEngineSetup } from "./LocalEngineSetup.js";
import { nothingSetUp, splitSetupProviders } from "./provider-pane-rows.js";
import { useKeyStoreName } from "./key-store-text.js";
import { useLocalEnginePane } from "./use-local-engine-pane.js";
import { useProviderCommands } from "./use-provider-actions.js";
import { useProviderModels } from "./use-provider-models.js";
import { useProviderPaneController } from "./use-provider-pane-controller.js";
import { useProviderPaneData, type ProviderPaneData } from "./use-provider-pane-data.js";
import { useProviderPaneModel } from "./use-provider-pane-model.js";
import { useProviderSelection } from "./use-provider-selection.js";
import { useProviderSettingsEdits } from "./use-provider-settings-edits.js";
import type { SecretChange } from "../../domain/settings-secret-patch.js";

/** Below this pane width the list and the detail become two levels. @provenance design */
const NARROW_PANE_WIDTH = 640;

/** How often the pane asks again while the engine is not connected. @provenance design */
const RECONNECT_MS = 3_000;

export interface ProvidersViewProps {
  mode: ThemeMode;
  actions: ProviderActions;
  settingsActions: ProviderSettingsActions;
  /** OS credential bridge; null = honest "desktop only" notice for keys. */
  credentialBridge: CredentialBridge | null;
  platform: DesktopPlatform;
  /** The model chats run on, with the provider in `settings.provider`. */
  activeModel: string | null;
  /** What the runtime lists for the live provider, shown until the pane has fetched its own. */
  availableModels: string[];
  /** Runtime `providerCatalogStatus` rows (absent = older runtime, nothing shown). */
  catalogStatus?: ReadonlyArray<ProviderCatalogStatusRow> | undefined;
  /** Runtime `connectedProviders`; absent = an older runtime, the pane derives the same rows. */
  connectedProviders?: ReadonlyArray<ConnectedProviderRow> | null | undefined;
  /** Runtime `modelChoices`: context windows and paused models. */
  modelChoices?: ReadonlyArray<ModelChoiceRef> | null | undefined;
  /** Runtime `localEngine`; absent = a build without Mokun's own engine. */
  localEngine?: LocalEngineStatus | null | undefined;
  /** Push the now-injected secrets to the runtime (native injects them). */
  onChanged: (change?: SecretChange) => void;
}

const isFindKey = (event: KeyboardEvent): boolean =>
  (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f";

/** While the runtime is away the pane asks again by itself. */
function useReconnect(data: ProviderPaneData): void {
  useEffect(() => {
    if (!data.failed) return;
    const timer = setInterval(() => void data.reload(), RECONNECT_MS);
    return () => clearInterval(timer);
  }, [data.failed, data.reload]);
}

export function ProvidersView(props: ProvidersViewProps): JSX.Element {
  const { mode, actions, settingsActions, credentialBridge, onChanged } = props;
  const catalogStatus = props.catalogStatus ?? [];
  const data = useProviderPaneData(
    actions,
    settingsActions,
    props.connectedProviders,
    Boolean(props.localEngine)
  );
  const announcer = useAnnouncer();
  const confirm = useConfirmAlert(mode);
  const [frameRef, width] = useElementWidth<HTMLDivElement>();
  const [sheetOpen, setSheetOpen] = useState(false);
  const detailRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const openSheet = useCallback(() => setSheetOpen(true), []);
  const pick = useProviderSelection(data.rows, !data.loading, openSheet);
  const selectedId = pick.selection.kind === "provider" ? pick.selection.providerId : null;
  const showsEngine = selectedId === LOCAL_ENGINE_PROVIDER;
  const entry =
    (!showsEngine && data.providers.find((candidate) => candidate.id === selectedId)) || null;
  const models = useProviderModels(actions, entry, data.settings);
  const edits = useProviderSettingsEdits({
    settings: data.settings,
    latestSettings: data.latestSettings,
    setSettings: data.setSettings,
    settingsActions,
    onChanged
  });
  const commands = useProviderCommands({
    actions,
    settingsActions,
    credentialBridge,
    data,
    models,
    selectedId: entry?.id ?? null,
    announcer,
    onChanged
  });
  const model = useProviderPaneModel({
    data,
    modelChoices: props.modelChoices ?? null,
    activeModel: props.activeModel,
    storeName: useKeyStoreName(props.platform, credentialBridge, commands.keyBusy),
    catalogStatus
  });
  const controller = useProviderPaneController({
    data,
    pick,
    commands,
    model,
    confirm,
    announcer,
    closeSheet: () => setSheetOpen(false)
  });

  const needsSetup = nothingSetUp(data.rows);
  const local = useLocalEnginePane({
    status: props.localEngine ?? null,
    actions,
    settingsActions,
    onChanged,
    data,
    model,
    shown: needsSetup || showsEngine
  });

  useReconnect(data);

  const setup = {
    mode,
    discover: actions.discoverLocalServers,
    ...splitSetupProviders(data.providers),
    ...controller.setup
  };
  let body: JSX.Element;
  if (data.loading) {
    body = <ProviderPaneSkeleton mode={mode} />;
  } else if (data.failed && data.providers.length === 0) {
    body = <ProviderOffline mode={mode} onRetry={() => void data.reload()} />;
  } else if (needsSetup) {
    body = (
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "4px 32px 28px" }}>
        <ProviderEmptyState
          {...setup}
          storeName={model.storeName}
          onShowAll={openSheet}
          localEngine={
            <LocalEngineSetup
              mode={mode}
              local={local}
              settings={data.settings}
              live={model.live}
            />
          }
        />
      </div>
    );
  } else {
    body = (
      <ProviderMasterDetail
        mode={mode}
        narrow={width !== null && width < NARROW_PANE_WIDTH}
        actions={actions}
        credentialsAvailable={credentialBridge !== null}
        catalogStatus={catalogStatus}
        modelChoices={props.modelChoices ?? null}
        availableModels={props.availableModels}
        data={data}
        pick={pick}
        entry={entry}
        models={models}
        edits={edits}
        commands={commands}
        model={model}
        controller={controller}
        local={local}
        detailRef={detailRef}
        searchRef={searchRef}
        onAdd={openSheet}
      />
    );
  }

  return (
    <div
      ref={frameRef}
      onKeyDown={(event) => {
        if (!isFindKey(event) || !searchRef.current) return;
        event.preventDefault();
        searchRef.current.focus();
      }}
      style={{ display: "flex", flexDirection: "column", minHeight: 0, height: "100%" }}
    >
      {body}
      {announcer.element}
      {confirm.element}
      {sheetOpen ? (
        <AddProviderSheet
          {...setup}
          connected={new Set(data.rows.map((candidate) => candidate.provider))}
          onClose={() => setSheetOpen(false)}
        />
      ) : null}
    </div>
  );
}
