/**
 * "Always allowed" (Swift `StandingGrantsSection`): everything that runs without asking because the user
 * once said so, in one searchable list. A project lists its own and leads to the app's; the app also
 * names what Mokun ships allowed.
 */

import { useEffect, useRef, useState, type JSX } from "react";
import type { ShellSecurityLevel } from "../../domain/shell-security.js";
import {
  shownStandingGrants,
  standingGrantFilters,
  type StandingGrant,
  type StandingGrantFilter
} from "../../domain/standing-grants.js";
import { formatLocale } from "../../domain/ui-locale.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { SearchField, TextField } from "../../ui/primitives/TextField.js";
import { iconSizes, type ThemeMode } from "../../ui/theme/tokens.js";
import { SettingsBareNote, SettingsDisclosureRow, SettingsRowLink } from "./SettingsMarkedRow.js";
import { SettingsButton, SettingsCaption } from "./settings-controls.js";
import type { StandingGrantsActions } from "./shell-security-port.js";
import {
  StandingGrantRows,
  StandingGrantsCleanupDialog,
  VISIBLE_GRANT_ROWS
} from "./StandingGrantRows.js";
import { useStandingGrants } from "./use-standing-grants.js";

const TITLE = uiText("shellSecurity.grants.title");

const FILTER_LABEL: Readonly<Record<StandingGrantFilter, string>> = {
  all: uiText("shellSecurity.grants.filter.all"),
  commands: uiText("shellSecurity.grants.filter.commands"),
  folders: uiText("shellSecurity.grants.filter.folders"),
  access: uiText("shellSecurity.grants.filter.access"),
  connectors: uiText("shellSecurity.grants.filter.connectors"),
  websites: uiText("shellSecurity.grants.filter.websites")
};

/** The field behind "Add": one command prefix. */
function AddRow({
  mode,
  onAllow
}: {
  mode: ThemeMode;
  onAllow: (prefix: string) => void;
}): JSX.Element {
  const [draft, setDraft] = useState("");
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  const prefix = draft.trim();
  const submit = (): void => {
    if (prefix === "") return;
    setDraft("");
    onAllow(prefix);
  };
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <TextField
        ref={field}
        size="settings"
        mode={mode}
        aria-label={uiText("shellSecurity.grants.placeholder")}
        placeholder={uiText("shellSecurity.grants.placeholder")}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") submit();
        }}
        style={{ flex: 1 }}
      />
      <SettingsButton mode={mode} disabled={prefix === ""} onClick={submit}>
        {uiText("shellSecurity.grants.allow")}
      </SettingsButton>
    </div>
  );
}

function GrantList({
  mode,
  own,
  homeDir,
  onRemove
}: {
  mode: ThemeMode;
  own: readonly StandingGrant[];
  homeDir: string;
  onRemove: (grant: StandingGrant) => void;
}): JSX.Element {
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<StandingGrantFilter>("all");
  const filters = standingGrantFilters(own);
  // Back to all once the last entry of the chosen kind is gone.
  const filter = filters.includes(chosen) ? chosen : "all";
  const shown = shownStandingGrants(own, filter, query, homeDir);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
      {own.length > VISIBLE_GRANT_ROWS || filters.length > 0 ? (
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <SearchField
            size="settings"
            mode={mode}
            aria-label={uiText("shellSecurity.grants.search")}
            placeholder={uiText("shellSecurity.grants.search")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onClear={() => setQuery("")}
            style={{ flex: "1 1 160px" }}
          />
          {filters.length > 0 ? (
            <SegmentedControl
              mode={mode}
              scale="settings"
              label={uiText("shellSecurity.grants.show")}
              value={filter}
              onChange={setChosen}
              segments={filters.map((value) => ({
                value,
                label: FILTER_LABEL[value],
                title: FILTER_LABEL[value]
              }))}
            />
          ) : null}
        </div>
      ) : null}
      {shown.length === 0 ? (
        <SettingsCaption mode={mode}>
          {uiText(
            own.length === 0 ? "shellSecurity.grants.empty" : "shellSecurity.grants.nothingFound"
          )}
        </SettingsCaption>
      ) : (
        <StandingGrantRows
          mode={mode}
          label={TITLE}
          grants={shown}
          homeDir={homeDir}
          onRemove={onRemove}
        />
      )}
    </div>
  );
}

/** What Mokun ships allowed, folded behind one line. */
function ShippedGrants({
  mode,
  grants,
  homeDir,
  onRemove
}: {
  mode: ThemeMode;
  grants: readonly StandingGrant[];
  homeDir: string;
  onRemove: (grant: StandingGrant) => void;
}): JSX.Element | null {
  if (grants.length === 0) return null;
  const title = uiText("shellSecurity.grants.shipped");
  return (
    <SettingsDisclosureRow mode={mode} glyph="check" title={title}>
      <StandingGrantRows
        mode={mode}
        label={title}
        grants={grants}
        homeDir={homeDir}
        onRemove={onRemove}
      />
    </SettingsDisclosureRow>
  );
}

function GrantsAccessory({
  mode,
  canCleanUp,
  adding,
  onCleanUp,
  onToggleAdd
}: {
  mode: ThemeMode;
  canCleanUp: boolean;
  adding: boolean;
  onCleanUp: () => void;
  onToggleAdd: () => void;
}): JSX.Element {
  return (
    <div style={{ display: "flex", gap: 8 }}>
      {canCleanUp ? (
        <SettingsButton mode={mode} onClick={onCleanUp}>
          {uiText("shellSecurity.grants.cleanUp")}
        </SettingsButton>
      ) : null}
      <SettingsButton mode={mode} aria-expanded={adding} onClick={onToggleAdd}>
        <PhosphorGlyph id="plus" size={iconSizes.inline} />
        {uiText("settings.common.add")}
      </SettingsButton>
    </div>
  );
}

export interface StandingGrantsSectionProps {
  mode: ThemeMode;
  level: ShellSecurityLevel;
  actions: StandingGrantsActions;
  version: number;
  homeDir: string;
  sandboxIsActive: boolean;
  onOpenAppSettings: () => void;
}

export function StandingGrantsSection({
  mode,
  level,
  actions,
  version,
  homeDir,
  sandboxIsActive,
  onOpenAppSettings
}: StandingGrantsSectionProps): JSX.Element | null {
  const list = useStandingGrants(actions, version);
  const [adding, setAdding] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const cleanable = list.own.filter((grant) => grant.cleanup !== undefined);
  const remove = (grant: StandingGrant): void => list.revoke([grant]);
  return (
    <SettingsPaneCard
      mode={mode}
      title={TITLE}
      accessory={
        <GrantsAccessory
          mode={mode}
          canCleanUp={cleanable.length > 0}
          adding={adding}
          onCleanUp={() => setCleaning(true)}
          onToggleAdd={() => setAdding(!adding)}
        />
      }
    >
      {adding ? <AddRow mode={mode} onAllow={(prefix) => list.allow([prefix])} /> : null}
      {list.loaded ? (
        <GrantList mode={mode} own={list.own} homeDir={homeDir} onRemove={remove} />
      ) : list.failure === null ? (
        <Spinner size="mini" />
      ) : null}
      {level === "app" ? (
        <ShippedGrants mode={mode} grants={list.shipped} homeDir={homeDir} onRemove={remove} />
      ) : (
        <SettingsRowLink
          mode={mode}
          title={uiText("shellSecurity.grants.everywhere")}
          value={list.everywhere > 0 ? list.everywhere.toLocaleString(formatLocale) : undefined}
          onClick={onOpenAppSettings}
        />
      )}
      {list.failure !== null ? (
        <InlineError mode={mode} size="body">
          {list.failure}
        </InlineError>
      ) : null}
      {sandboxIsActive ? (
        <SettingsBareNote mode={mode}>
          {uiText("shellSecurity.grants.sandboxHint")}
        </SettingsBareNote>
      ) : null}
      {cleaning ? (
        <CleanupSlot>
          <StandingGrantsCleanupDialog
            mode={mode}
            candidates={cleanable}
            homeDir={homeDir}
            onClose={() => setCleaning(false)}
            onRemove={(grants) => {
              setCleaning(false);
              list.revoke(grants);
            }}
          />
        </CleanupSlot>
      ) : null}
    </SettingsPaneCard>
  );
}

/** The dialog lives on `<body>`; in the card it takes no row. */
function CleanupSlot({ children }: { children: JSX.Element }): JSX.Element {
  return children;
}
CleanupSlot.settingsRole = "bare" as const;
