/**
 * The detail of one provider: header (with Check again and Remove), the banner when it does not
 * answer, the Connection group and the Models group.
 * Every edit is saved as it is made (`SettingsEdits`, `ProviderCommands`).
 */

import type { JSX, RefObject } from "react";
import { useEffect, useState } from "react";
import type { ConnectedProviderRow } from "../../domain/connected-providers.js";
import type { ProviderCatalogStatusRow } from "../../domain/provider-catalog-status.js";
import type { ModelChoiceRef } from "../../domain/unavailable-models.js";
import { uiText } from "../../i18n/ui-text.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { relativeOpened } from "../welcome/WelcomeRecentSpaceRow.js";
import { ProviderConnection } from "./ProviderConnection.js";
import { ProviderDetailHeader } from "./ProviderDetailHeader.js";
import { ProviderModelsGroup, type ModelsEmpty } from "./ProviderModelsGroup.js";
import { ProviderUnreachableBanner } from "./ProviderUnreachableBanner.js";
import type { ChatgptPlanActions } from "./chatgpt-plan.js";
import type { ProviderEntry } from "./provider-catalog.js";
import {
  buildModelRows,
  initialModelTab,
  pauseForCredential,
  type ModelTab
} from "./provider-model-rows.js";
import { needsAddress, providerHeaderStatus } from "./provider-pane-rows.js";
import {
  autoRefreshModelsOff,
  reliabilityTierFrom,
  type EnabledModel
} from "./provider-settings-model.js";
import { turnOffPlan } from "./provider-switch-plan.js";
import type { ProviderCommands } from "./use-provider-actions.js";
import type { ProviderModelsState } from "./use-provider-models.js";
import type { SettingsEdits } from "./use-provider-settings-edits.js";

export interface ProviderDetailProps {
  mode: ThemeMode;
  /** Narrow pane: form labels above their fields. */
  stacked: boolean;
  entry: ProviderEntry;
  /** The name shown (a custom provider's own). */
  name: string;
  row: ConnectedProviderRow;
  status: ProviderCatalogStatusRow | undefined;
  settings: Record<string, unknown> | null;
  checked: ReadonlyArray<EnabledModel>;
  choices: ReadonlyArray<ModelChoiceRef>;
  /** What the runtime lists when the pane has fetched nothing yet. */
  fallbackModels: ReadonlyArray<string>;
  live: { provider: string; model: string | null };
  edits: SettingsEdits;
  commands: ProviderCommands;
  models: ProviderModelsState;
  credentialsAvailable: boolean;
  storeName: string | null;
  chatgptPlan: ChatgptPlanActions | undefined;
  searchRef: RefObject<HTMLInputElement | null>;
  onRemove: (() => void) | undefined;
}

/**
 * What the detail knows of the provider's server. An endpoint without an address has no list, no
 * answer and nothing to check: what was recorded for it is not said.
 */
function serverFacts(props: ProviderDetailProps) {
  const { entry, row, status, models } = props;
  const unaddressed = needsAddress(entry.id, props.settings);
  const answer = unaddressed ? undefined : status;
  return {
    unaddressed,
    status: answer,
    catalog: unaddressed ? [] : (models.catalogFor(entry.id) ?? props.fallbackModels),
    // The banner already says why it does not answer.
    modelsError: unaddressed || answer?.state === "unreachable" ? null : models.error,
    canCheck: !unaddressed && (row.kind !== "plan" || row.credential !== "missing"),
    header: providerHeaderStatus(row, answer, undefined, undefined, unaddressed)
  };
}

function emptyKind(
  row: ConnectedProviderRow,
  catalogSize: number,
  checkedCount: number,
  loading: boolean,
  unaddressed: boolean
): ModelsEmpty {
  if (unaddressed && checkedCount === 0) return "needsAddress";
  if (catalogSize > 0 || checkedCount > 0) return null;
  if (row.credential === "missing") return "needsCredential";
  return loading ? null : "none";
}

export function ProviderDetail(props: ProviderDetailProps): JSX.Element {
  const { mode, entry, row, edits, commands, models } = props;
  const server = serverFacts(props);
  const { catalog, status, canCheck } = server;
  const [tab, setTab] = useState<ModelTab | null>(null);
  const [query, setQuery] = useState("");
  useEffect(() => {
    setTab(null);
    setQuery("");
  }, [entry.id]);
  const base = {
    providerId: entry.id,
    catalog,
    checked: props.checked,
    choices: props.choices.length > 0 ? props.choices : null,
    live: props.live,
    fallbackPause: pauseForCredential(row.credential),
    query
  };
  const checkedCount = props.checked.filter((model) => model.provider === entry.id).length;
  const shownTab = tab ?? initialModelTab(checkedCount);
  const rows = buildModelRows({ ...base, tab: shownTab });
  const listAge =
    status && status.catalogFetchedAt !== null ? relativeOpened(status.catalogFetchedAt) : null;
  const keyed = entry.keyedCredentials === true || row.kind === "apiKey";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 32, minWidth: 0 }}>
      <ProviderDetailHeader
        mode={mode}
        providerId={entry.id}
        name={props.name}
        description={entry.description}
        status={server.header}
        serves={row.isLive}
        checking={commands.checking}
        onCheck={canCheck ? () => commands.check(entry) : undefined}
        onRemove={props.onRemove}
      />
      <ProviderUnreachableBanner
        mode={mode}
        name={props.name}
        status={status}
        error={commands.checkError}
        checking={commands.checking}
        listAge={status?.state === "unreachable" ? listAge : null}
        onCheck={() => commands.check(entry)}
      />
      <ProviderConnection
        mode={mode}
        provider={entry}
        stacked={props.stacked}
        fieldValue={(key) => edits.fieldValue(entry, key)}
        fieldError={(key) => edits.fieldError(entry.id, key)}
        onCommit={(key, value) => edits.commitField(entry, key, value)}
        firstTime={keyed && row.credential === "missing"}
        chatgptPlan={props.chatgptPlan}
        keyRow={{
          available: props.credentialsAvailable,
          saved: commands.keySaved(entry.id),
          storeName: props.storeName,
          rejected: row.credential === "rejected",
          rejectedDetail: row.credential === "rejected" ? (status?.lastError ?? null) : null,
          busy: commands.keyBusy,
          error: commands.keyError,
          onSave: (key) => commands.saveKey(entry, key)
        }}
      />
      <ProviderModelsGroup
        mode={mode}
        stacked={props.stacked}
        providerName={props.name}
        rows={rows}
        tab={shownTab}
        onTab={setTab}
        query={query}
        onQuery={setQuery}
        searchRef={props.searchRef}
        loading={models.loading}
        error={server.modelsError}
        onReload={models.refresh}
        empty={emptyKind(row, catalog.length, checkedCount, models.loading, server.unaddressed)}
        pausedCount={rows.pausedCount}
        staleNote={
          listAge && autoRefreshModelsOff(props.settings)
            ? uiText("providerPane.models.listFrom", { when: listAge })
            : null
        }
        providerNote={
          entry.id === "opencodego" ? uiText("providers.settings.opencodegoNotice") : null
        }
        tier={
          entry.isLocal
            ? {
                value: reliabilityTierFrom(props.settings),
                onSelect: edits.setReliabilityTier
              }
            : null
        }
        offPlanFor={(model) =>
          turnOffPlan({ provider: entry.id, model: model.model }, props.live, props.choices)
        }
        onToggle={(model) => edits.toggleModel(entry.id, model)}
        onSetOverrides={(model, overrides) => edits.setOverrides(entry.id, model, overrides)}
      />
    </div>
  );
}
