/**
 * The "Models" group of a provider: filter tabs
 * and search once there are more than eight, the one reload button (the only
 * way to ask the provider again), the rows, and the callouts that say what is
 * missing (choose a model, a paused model, no key yet).
 */

import type { JSX, RefObject } from "react";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { PopupMenuButton, type PopupMenuOption } from "../../ui/primitives/PopupMenuButton.js";
import { SearchField } from "../../ui/primitives/TextField.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { tierStyle } from "../../ui/theme/hierarchy.js";
import { paletteFor, sizeStyle, tileSizes, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { NoticeCard } from "../interactions/NoticeCard.js";
import { ProviderModelRow } from "./ProviderModelRow.js";
import type { ModelRowData, ModelRows, ModelTab } from "./provider-model-rows.js";
import type { ModelOverrides } from "./provider-settings-model.js";
import type { TurnOffPlan } from "./provider-switch-plan.js";

/** What the group says when it has no rows to show. */
export type ModelsEmpty = "needsCredential" | "needsAddress" | "none" | null;

export interface ProviderModelsGroupProps {
  mode: ThemeMode;
  /** No provider list beside the detail: the group says how many models are in the chat menu itself. */
  stacked: boolean;
  providerName: string;
  rows: ModelRows;
  tab: ModelTab;
  onTab: (tab: ModelTab) => void;
  query: string;
  onQuery: (query: string) => void;
  searchRef: RefObject<HTMLInputElement | null>;
  loading: boolean;
  error: string | null;
  onReload: () => void;
  /** No key, sign-in or address yet: the list is empty on purpose. */
  empty: ModelsEmpty;
  pausedCount: number;
  /** "From the list of 2 hours ago", while the provider does not answer. */
  staleNote: string | null;
  /** A provider note that guards models (training on input, free-only models). */
  providerNote: string | null;
  tier: { value: string; onSelect: (value: string) => void } | null;
  offPlanFor: (row: ModelRowData) => TurnOffPlan;
  onToggle: (model: string) => void;
  onSetOverrides: (model: string, overrides: ModelOverrides) => void;
}

function tierOptions(): ReadonlyArray<PopupMenuOption<string>> {
  return [
    { value: "auto", label: uiText("providers.models.tierAuto") },
    { value: "fragile", label: uiText("providers.models.tierFragile") },
    { value: "capable", label: uiText("providers.models.tierCapable") }
  ];
}

function Callouts(props: ProviderModelsGroupProps): JSX.Element {
  const { mode, rows, pausedCount, empty, loading, providerName } = props;
  return (
    <>
      {rows.checkedCount === 0 && empty === null && rows.total > 0 && !loading ? (
        <NoticeCard
          mode={mode}
          tone="warning"
          role="status"
          margin="0"
          title={uiText("providerPane.models.chooseTitle")}
        >
          {uiText("providerPane.models.chooseBody", { provider: providerName })}
        </NoticeCard>
      ) : null}
      {pausedCount > 0 ? (
        <NoticeCard
          mode={mode}
          tone="info"
          role="status"
          margin="0"
          glyph="pause"
          title={uiText("providerPane.models.pausedTitle", { count: pausedCount })}
        >
          {uiText("providerPane.models.pausedBody", { count: pausedCount })}
        </NoticeCard>
      ) : null}
    </>
  );
}

/** Why there is no list, when there is none on purpose; null: show the rows. */
function emptyBlock(mode: ThemeMode, empty: ModelsEmpty, loading: boolean): JSX.Element | null {
  if (empty === "needsCredential") {
    return (
      <EmptyState
        mode={mode}
        glyph="key"
        title={uiText("providerPane.models.needsKeyTitle")}
        text={uiText("providerPane.models.needsKeyBody")}
      />
    );
  }
  if (empty === "needsAddress") {
    return (
      <EmptyState mode={mode} glyph="plug" text={uiText("providerPane.models.needsAddress")} />
    );
  }
  if (empty === "none" && !loading) {
    return <EmptyState mode={mode} glyph="cpu" text={uiText("providers.models.noModels")} />;
  }
  return null;
}

export function ProviderModelsGroup(props: ProviderModelsGroupProps): JSX.Element {
  const { mode, rows, tab, query, loading, error, empty, staleNote, tier, providerNote } = props;
  const palette = paletteFor(mode);
  const shown = rows.rows;
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <h3 style={{ ...tierStyle(mode, "group"), margin: 0 }}>
          {uiText("providers.models.title")}
        </h3>
        {props.stacked ? (
          <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
            {uiText("providerPane.models.inMenu", { count: rows.checkedCount })}
          </span>
        ) : null}
        <span style={{ flex: 1 }} />
        {loading ? <Spinner size="small" tone="inherit" /> : null}
        <ToolbarButton
          mode={mode}
          label={uiText("providers.models.refresh")}
          glyph="arrow-clockwise"
          size={tileSizes.md}
          onClick={props.onReload}
          disabled={loading || empty === "needsAddress"}
        />
      </div>
      {rows.filterable ? (
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <SegmentedControl
            mode={mode}
            label={uiText("providerPane.models.filter")}
            value={tab}
            onChange={props.onTab}
            segments={[
              {
                value: "menu",
                label: uiText("providerPane.models.tabMenu", { count: rows.checkedCount }),
                title: uiText("providerPane.models.tabMenu", { count: rows.checkedCount })
              },
              {
                value: "all",
                label: uiText("providerPane.models.tabAll", { count: rows.total }),
                title: uiText("providerPane.models.tabAll", { count: rows.total })
              }
            ]}
          />
          <SearchField
            mode={mode}
            fluid
            ref={props.searchRef}
            aria-label={uiText("providers.models.search")}
            placeholder={uiText("providerPane.models.searchPlaceholder")}
            value={query}
            onChange={(event) => props.onQuery(event.target.value)}
            onClear={() => props.onQuery("")}
            style={{ flex: 1 }}
          />
        </div>
      ) : null}
      <Callouts {...props} />
      {error ? (
        <InlineError mode={mode} size="body">
          {error}
        </InlineError>
      ) : null}
      {emptyBlock(mode, empty, loading) ?? (
        <>
          {rows.filterable && query.trim() ? (
            <span style={{ ...sizeStyle("caption"), color: palette.inkSecondary }}>
              {uiText("providerPane.models.matches", {
                shown: shown.length,
                total: rows.total,
                query: query.trim()
              })}
            </span>
          ) : null}
          {staleNote ? (
            <span style={{ ...sizeStyle("caption"), color: palette.inkSecondary }}>
              {staleNote}
            </span>
          ) : null}
          {shown.length > 0 ? (
            <div
              role="list"
              aria-label={uiText("providers.models.title")}
              style={{ display: "flex", flexDirection: "column" }}
            >
              {shown.map((row) => (
                <ProviderModelRow
                  key={row.model}
                  mode={mode}
                  row={row}
                  offPlan={props.offPlanFor(row)}
                  onToggle={() => props.onToggle(row.model)}
                  onSetOverrides={(overrides) => props.onSetOverrides(row.model, overrides)}
                />
              ))}
            </div>
          ) : rows.filterable ? (
            <EmptyState
              mode={mode}
              glyph="magnifying-glass"
              text={uiText("providers.models.noMatch", { query })}
            />
          ) : null}
        </>
      )}
      {providerNote ? (
        <p style={{ ...sizeStyle("bodySmall"), color: palette.inkSecondary, margin: 0 }}>
          {providerNote}
        </p>
      ) : null}
      {tier ? (
        <div
          style={{ display: "flex", alignItems: "center", gap: 8, ...sizeStyle("body") }}
          title={uiText("providers.models.tierTitle")}
        >
          <span style={{ flex: 1, color: palette.inkSecondary }}>
            {uiText("providers.models.tier")}
          </span>
          <PopupMenuButton
            mode={mode}
            ariaLabel={uiText("providers.models.tier")}
            options={tierOptions()}
            value={
              tierOptions().some((option) => option.value === tier.value) ? tier.value : "auto"
            }
            onSelect={tier.onSelect}
            align="end"
          />
        </div>
      ) : null}
    </section>
  );
}
