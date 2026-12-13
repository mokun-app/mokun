/**
 * Settings › Providers — master / detail. The left column lists "All models"
 * and the connected providers in the order they were added; the right shows
 * the selection: a provider's connection and models, or every checked model.
 * Nothing here has a Save button: a valid value is saved as it is made, a
 * model switch at once. With no provider set up the pane is the setup itself;
 * on a narrow pane the two columns become two levels.
 */

import type { JSX } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ConnectedProviderRow } from "../../domain/connected-providers.js";
import type { ProviderCatalogStatusRow } from "../../domain/provider-catalog-status.js";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import type { ModelChoiceRef } from "../../domain/unavailable-models.js";
import type { CredentialBridge } from "../../infrastructure/tauri/credential-bridge.js";
import { useConfirmAlert } from "../../ui/primitives/AlertDialog.js";
import { useElementWidth } from "../../ui/primitives/use-element-width.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { AddProviderSheet } from "./AddProviderSheet.js";
import { useAnnouncer } from "./Announcer.js";
import { ProviderEmptyState } from "./ProviderEmptyState.js";
import { ProviderMasterDetail } from "./ProviderMasterDetail.js";
import { ProviderOffline } from "./ProviderOffline.js";
import { ProviderPaneSkeleton } from "./ProviderPaneSkeleton.js";
import type { ProviderActions, ProviderSettingsActions } from "./provider-actions.js";
import { splitSetupProviders } from "./provider-pane-rows.js";
import { useProviderCommands } from "./use-provider-actions.js";
import { useProviderModels } from "./use-provider-models.js";
import { useProviderPaneController } from "./use-provider-pane-controller.js";
import { useProviderPaneData } from "./use-provider-pane-data.js";
import { useProviderPaneModel } from "./use-provider-pane-model.js";
import { useProviderSelection } from "./use-provider-selection.js";
import { useProviderSettingsEdits } from "./use-provider-settings-edits.js";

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
  /** Push the now-injected secrets to the runtime (native injects them). */
  onChanged: () => void;
}

export function ProvidersView(props: ProvidersViewProps): JSX.Element {
  const { mode, actions, settingsActions, credentialBridge, onChanged } = props;
  const catalogStatus = props.catalogStatus ?? [];
  const data = useProviderPaneData(actions, settingsActions, props.connectedProviders);
  const announcer = useAnnouncer();
  const confirm = useConfirmAlert(mode);
  const [frameRef, width] = useElementWidth<HTMLDivElement>();
  const [sheetOpen, setSheetOpen] = useState(false);
  const detailRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const openSheet = useCallback(() => setSheetOpen(true), []);
  const pick = useProviderSelection(data.rows, !data.loading, openSheet);
  const { selection } = pick;
  const entry =
    selection.kind === "provider"
      ? (data.providers.find((candidate) => candidate.id === selection.providerId) ?? null)
      : null;
  const models = useProviderModels(actions, entry);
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
    platform: props.platform,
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

  // While the engine is away the pane asks again by itself.
  useEffect(() => {
    if (!data.failed) return;
    const timer = setInterval(() => void data.reload(), RECONNECT_MS);
    return () => clearInterval(timer);
  }, [data.failed, data.reload]);

  const { keyProviders, plan } = splitSetupProviders(data.providers);
  let body: JSX.Element;
  if (data.loading) {
    body = <ProviderPaneSkeleton mode={mode} />;
  } else if (data.failed && data.providers.length === 0) {
    body = <ProviderOffline mode={mode} onRetry={() => void data.reload()} />;
  } else if (data.rows.length === 0) {
    body = (
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "4px 32px 28px" }}>
        <ProviderEmptyState
          mode={mode}
          discover={actions.discoverLocalServers}
          keyProviders={keyProviders}
          plan={plan}
          storeName={model.storeName}
          onShowAll={openSheet}
          {...controller.setup}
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
        if (
          (event.metaKey || event.ctrlKey) &&
          event.key.toLowerCase() === "f" &&
          searchRef.current
        ) {
          event.preventDefault();
          searchRef.current.focus();
        }
      }}
      style={{ display: "flex", flexDirection: "column", minHeight: 0, height: "100%" }}
    >
      {body}
      {announcer.element}
      {confirm.element}
      {sheetOpen ? (
        <AddProviderSheet
          mode={mode}
          discover={actions.discoverLocalServers}
          connected={new Set(data.rows.map((candidate) => candidate.provider))}
          keyProviders={keyProviders}
          plan={plan}
          onClose={() => setSheetOpen(false)}
          {...controller.setup}
        />
      ) : null}
    </div>
  );
}
