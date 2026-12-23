/**
 * The two columns of the Providers pane — the list and the detail of its
 * selection — or, on a narrow pane, whichever of the two levels is open.
 */

import type { JSX, KeyboardEvent, RefObject } from "react";
import type { ProviderCatalogStatusRow } from "../../domain/provider-catalog-status.js";
import { providerCatalogRow } from "../../domain/provider-catalog-status.js";
import type { ModelChoiceRef } from "../../domain/unavailable-models.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import {
  iconSizes,
  opacity,
  paletteFor,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { SHELL_MODAL_METRICS } from "../../application/derived/shell-modal-metrics.js";
import { AllModelsDetail } from "./AllModelsDetail.js";
import { LOCAL_ENGINE_PROVIDER } from "../local-models/local-model-actions.js";
import type { LocalModels } from "../local-models/use-local-models.js";
import { LocalEngineDetail } from "./LocalEngineDetail.js";
import { ProviderDetail } from "./ProviderDetail.js";
import { ProviderList } from "./ProviderList.js";
import type { ProviderActions } from "./provider-actions.js";
import type { ProviderEntry } from "./provider-catalog.js";
import type { ProviderCommands } from "./use-provider-actions.js";
import type { ProviderModelsState } from "./use-provider-models.js";
import type { ProviderPaneController } from "./use-provider-pane-controller.js";
import type { ProviderPaneData } from "./use-provider-pane-data.js";
import type { ProviderPaneModel } from "./use-provider-pane-model.js";
import type { SettingsEdits } from "./use-provider-settings-edits.js";
import type { ProviderSelection } from "./use-provider-selection.js";

export interface MasterDetailProps {
  mode: ThemeMode;
  narrow: boolean;
  actions: ProviderActions;
  credentialsAvailable: boolean;
  catalogStatus: ReadonlyArray<ProviderCatalogStatusRow>;
  modelChoices: ReadonlyArray<ModelChoiceRef> | null;
  availableModels: string[];
  data: ProviderPaneData;
  pick: ProviderSelection;
  entry: ProviderEntry | null;
  models: ProviderModelsState;
  edits: SettingsEdits;
  commands: ProviderCommands;
  model: ProviderPaneModel;
  controller: ProviderPaneController;
  local: LocalModels;
  detailRef: RefObject<HTMLDivElement | null>;
  searchRef: RefObject<HTMLInputElement | null>;
  onAdd: () => void;
}

function isTextEntry(target: EventTarget): boolean {
  return (
    target instanceof HTMLElement &&
    (target.matches("input, textarea, select") || target.isContentEditable)
  );
}

function PaneDetail(props: MasterDetailProps): JSX.Element | null {
  const { mode, pick, entry, data, model, edits, commands } = props;
  if (pick.selection.kind === "allModels") {
    return (
      <AllModelsDetail
        mode={mode}
        enabledModels={model.checked}
        providerName={model.nameOf}
        choices={props.modelChoices}
        onRename={edits.renameModel}
        onRemove={edits.removeModel}
        onOpenProvider={(providerId) => pick.select({ kind: "provider", providerId })}
      />
    );
  }
  if (pick.selection.providerId === LOCAL_ENGINE_PROVIDER) {
    return (
      <LocalEngineDetail
        mode={mode}
        local={props.local}
        settings={data.settings}
        checked={model.checked}
        choices={model.choices}
        live={model.live}
        onToggle={(id) => edits.toggleModel(LOCAL_ENGINE_PROVIDER, id)}
      />
    );
  }
  const row = entry ? data.rows.find((candidate) => candidate.provider === entry.id) : undefined;
  if (!entry || !row) return null;
  return (
    <ProviderDetail
      mode={mode}
      stacked={props.narrow}
      entry={entry}
      name={model.nameOf(entry.id)}
      row={row}
      status={providerCatalogRow(props.catalogStatus, entry.id)}
      settings={data.settings}
      checked={model.checked}
      choices={model.choices}
      fallbackModels={entry.id === model.liveProvider ? props.availableModels : []}
      live={model.live}
      edits={edits}
      commands={commands}
      models={props.models}
      credentialsAvailable={props.credentialsAvailable}
      storeName={model.storeName}
      chatgptPlan={props.actions.chatgptPlan}
      searchRef={props.searchRef}
      onRemove={commands.canRemove ? () => props.controller.askRemove(entry) : undefined}
    />
  );
}

export function ProviderMasterDetail(props: MasterDetailProps): JSX.Element {
  const { mode, narrow, pick, data, model, commands, controller } = props;
  const showList = !narrow || pick.level === "list";
  const showDetail = !narrow || pick.level === "detail";
  const error = controller.actionError ?? props.edits.saveError;
  const back = (): void => {
    pick.setLevel("list");
    pick.requestListFocus();
  };
  const onDetailKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    const leaves =
      event.key === "Escape" || (event.key === "ArrowLeft" && !isTextEntry(event.target));
    if (!leaves || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    back();
  };
  const enterDetail = (): void => {
    pick.setLevel("detail");
    requestAnimationFrame(() =>
      props.detailRef.current
        ?.querySelector<HTMLElement>("input:not([disabled]), button:not([disabled])")
        ?.focus()
    );
  };
  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex" }}>
      {showList ? (
        <div
          style={{
            width: narrow ? "100%" : 256,
            flexShrink: 0,
            minHeight: 0,
            display: "flex",
            flexDirection: "column"
          }}
        >
          <ProviderList
            mode={mode}
            items={model.items}
            allModelsCount={model.checked.length}
            selection={pick.selection}
            onSelect={pick.select}
            onEnter={enterDetail}
            onAdd={props.onAdd}
            onRemove={(providerId) => {
              const target = data.providers.find((candidate) => candidate.id === providerId);
              if (providerId === LOCAL_ENGINE_PROVIDER) return;
              if (target && commands.canRemove) controller.askRemove(target);
            }}
            focusRequest={pick.focusList}
          />
        </div>
      ) : null}
      {showList && showDetail ? (
        <div
          aria-hidden="true"
          style={{
            width: 1,
            flexShrink: 0,
            background: withAlpha(paletteFor(mode).borderSoft, opacity.dimmed)
          }}
        />
      ) : null}
      {showDetail ? (
        <div
          ref={props.detailRef}
          onKeyDown={onDetailKeyDown}
          style={{
            flex: 1,
            minWidth: 0,
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: 14,
            padding: `8px ${SHELL_MODAL_METRICS.contentInset}px 40px`
          }}
        >
          {narrow ? (
            <Button
              mode={mode}
              variant="ghost"
              size="compact"
              style={{ alignSelf: "flex-start" }}
              onClick={back}
            >
              <PhosphorGlyph id="caret-left" size={iconSizes.inline} />
              {uiText("providerPane.back")}
            </Button>
          ) : null}
          {error ? (
            <InlineError mode={mode} size="body">
              {error}
            </InlineError>
          ) : null}
          <PaneDetail {...props} />
        </div>
      ) : null}
    </div>
  );
}
