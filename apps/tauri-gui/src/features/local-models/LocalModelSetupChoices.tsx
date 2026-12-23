/**
 * The choices of "Customize": the ones for everybody, and those behind "Expert
 * settings". A choice that equals the automatic value is not kept.
 */

import type { JSX } from "react";
import type { LocalModelSetup, LocalVersionRow } from "@mokun/runtime/ipc/browser";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { SettingsCard } from "../../ui/primitives/SettingsPaneCard.js";
import { Slider } from "../../ui/primitives/Slider.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { TextField } from "../../ui/primitives/TextField.js";
import { paletteFor, radii, sizeStyle, withAlpha, type ThemeMode } from "../../ui/theme/tokens.js";
import {
  SettingsAccentLink,
  SettingsPickerRow,
  SettingsToggleRow
} from "../settings/settings-controls.js";
import {
  idleSteps,
  idleText,
  layerSteps,
  lengthSteps,
  lengthText,
  shortTokens,
  temperatureSteps,
  temperatureText,
  versionName,
  versionSize
} from "./local-model-setup-text.js";
import { memorySize } from "./local-model-text.js";
import type { LocalModelSetupState } from "./use-local-model-setup.js";

interface ChoicesProps {
  mode: ThemeMode;
  state: LocalModelSetupState;
  setup: LocalModelSetup;
}

const AUTOMATIC = "automatic";

const kept = <T,>(value: T, automatic: T): T | undefined =>
  value === automatic ? undefined : value;

function LengthRow({ mode, state, setup }: ChoicesProps): JSX.Element {
  const palette = paletteFor(mode);
  const chosen = state.choices.contextTokens;
  const tokens = chosen ?? setup.automatic.contextTokens;
  const steps = lengthSteps(setup, tokens);
  const title = uiText("localModels.customize.length");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "4px 0" }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
        <span style={{ ...sizeStyle("body", "medium"), color: palette.ink }}>{title}</span>
        {chosen === undefined ? null : (
          <SettingsAccentLink
            mode={mode}
            label={uiText("localModels.customize.reset")}
            onClick={() => state.choose({ contextTokens: undefined })}
          />
        )}
        <span
          style={{
            marginInlineStart: "auto",
            ...sizeStyle("bodySmall"),
            fontVariantNumeric: "tabular-nums",
            color: palette.inkSecondary
          }}
        >
          {lengthText(tokens)}
        </span>
      </div>
      <Slider
        mode={mode}
        aria-label={title}
        aria-valuetext={lengthText(tokens)}
        min={0}
        max={steps.length - 1}
        value={steps.indexOf(tokens)}
        onChange={(event) => state.choose({ contextTokens: steps[Number(event.target.value)] })}
      />
      <div
        aria-hidden="true"
        style={{
          display: "flex",
          justifyContent: "space-between",
          ...sizeStyle("caption"),
          color: palette.inkMuted
        }}
      >
        <span>
          {uiText("localModels.customize.shortest", { tokens: shortTokens(setup.shortestTokens) })}
        </span>
        <span>
          {uiText("localModels.customize.longest", { tokens: shortTokens(setup.trainedTokens) })}
        </span>
      </div>
    </div>
  );
}

function VersionTile({
  mode,
  version,
  here,
  selected,
  onChoose
}: {
  mode: ThemeMode;
  version: LocalVersionRow;
  here: boolean;
  selected: boolean;
  onChoose: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onChoose}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 2,
        minWidth: 0,
        padding: "8px 12px",
        textAlign: "start",
        border: "none",
        borderRadius: radii.control,
        background: selected ? withAlpha(palette.accentFill, 0.14) : "transparent",
        boxShadow: `inset 0 0 0 ${selected ? 1.5 : 1}px ${selected ? palette.accentFill : palette.borderSoft}`
      }}
    >
      <span style={{ ...sizeStyle("bodySmall", "semibold"), color: palette.ink }}>
        {versionName(version)}
      </span>
      <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
        {versionSize(version, here)}
      </span>
    </button>
  );
}

function QualityRow({
  mode,
  state,
  setup,
  onShow
}: ChoicesProps & { onShow: (id: string) => void }): JSX.Element {
  const title = uiText("localModels.quality");
  const selected = state.other?.version ?? setup.version;
  // Another version that is here has its own choices.
  const choose = (row: LocalVersionRow): void =>
    row.installed && row.version !== setup.version
      ? onShow(`${setup.repo}:${row.version}`)
      : state.chooseVersion(row);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "4px 0" }}>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
        <span style={{ ...sizeStyle("body", "medium"), color: paletteFor(mode).ink }}>{title}</span>
        {state.readingVersions ? <Spinner size="small" /> : null}
      </span>
      {state.versions.length > 0 ? (
        <div
          role="group"
          aria-label={title}
          style={{
            display: "grid",
            gap: 8,
            gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))"
          }}
        >
          {state.versions.map((row) => (
            <VersionTile
              key={row.version}
              mode={mode}
              version={row}
              here={row.installed || row.version === setup.version}
              selected={row.version === selected}
              onChoose={() => choose(row)}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function LocalModelSetupChoices(
  props: ChoicesProps & { onShow: (id: string) => void }
): JSX.Element {
  const { mode, state, setup } = props;
  const { automatic, wordTable } = setup;
  const fromDrive = state.choices.tableOnDisk ?? automatic.tableOnDisk;
  return (
    <SettingsCard mode={mode}>
      {setup.shortestTokens < setup.trainedTokens ? <LengthRow {...props} /> : null}
      {state.readingVersions || state.versions.length > 1 ? <QualityRow {...props} /> : null}
      {wordTable ? (
        <SettingsToggleRow
          mode={mode}
          label={uiText("localModels.customize.tableOnDisk")}
          detail={uiText(
            fromDrive && wordTable.slowDrive
              ? "localModels.customize.tableOnSlowDrive"
              : "localModels.customize.tableOnDiskDetail",
            { size: memorySize(wordTable.sizeMiB) }
          )}
          checked={fromDrive}
          onChange={(on) => state.choose({ tableOnDisk: kept(on, automatic.tableOnDisk) })}
        />
      ) : null}
      <SettingsPickerRow
        mode={mode}
        label={uiText("localModels.customize.idle")}
        detail={uiText("localModels.customize.idleDetail")}
        value={String(state.choices.idleMinutes ?? automatic.idleMinutes)}
        options={idleSteps(setup).map((minutes) => ({
          value: String(minutes),
          label: idleText(minutes)
        }))}
        onChange={(minutes) =>
          state.choose({ idleMinutes: kept(Number(minutes), automatic.idleMinutes) })
        }
      />
    </SettingsCard>
  );
}

function NumberRow({
  mode,
  label,
  value,
  steps,
  text,
  onChange
}: {
  mode: ThemeMode;
  label: string;
  value: number | undefined;
  steps: number[];
  text: (step: number) => string;
  onChange: (value: number | undefined) => void;
}): JSX.Element {
  return (
    <SettingsPickerRow
      mode={mode}
      label={label}
      value={value === undefined ? AUTOMATIC : String(value)}
      options={[
        { value: AUTOMATIC, label: uiText("localModels.customize.automatic") },
        ...steps.map((step) => ({ value: String(step), label: text(step) }))
      ]}
      onChange={(next) => onChange(next === AUTOMATIC ? undefined : Number(next))}
    />
  );
}

const START_OPTION_EXAMPLE = "--ubatch-size 1024";

function StartOptionsRow({ mode, state, setup }: ChoicesProps): JSX.Element {
  const palette = paletteFor(mode);
  const title = uiText("localModels.customize.startOptions");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "4px 0" }}>
      <span style={{ ...sizeStyle("body", "medium"), color: palette.ink }}>{title}</span>
      <TextField
        mode={mode}
        size="settings"
        fluid
        mono
        aria-label={title}
        aria-invalid={setup.refusedOption !== undefined}
        placeholder={START_OPTION_EXAMPLE}
        value={state.choices.startOptions ?? ""}
        onChange={(event) => state.choose({ startOptions: event.target.value || undefined })}
      />
      {setup.refusedOption ? (
        <InlineError mode={mode} size="body">
          {uiText("localModels.customize.refusedOption", { option: setup.refusedOption })}
        </InlineError>
      ) : null}
    </div>
  );
}

export function LocalModelExpertChoices(props: ChoicesProps): JSX.Element {
  const { mode, state, setup } = props;
  const { choices, choose } = state;
  const { layers } = setup;
  return (
    <SettingsCard mode={mode}>
      <NumberRow
        mode={mode}
        label={uiText("localModels.customize.temperature")}
        value={choices.temperature}
        steps={temperatureSteps(choices.temperature)}
        text={temperatureText}
        onChange={(temperature) => choose({ temperature })}
      />
      {layers ? (
        <NumberRow
          mode={mode}
          label={uiText("localModels.customize.layers")}
          value={choices.gpuLayers}
          steps={layerSteps(layers, choices.gpuLayers)}
          text={(used) => uiText("localModels.text.share", { used, total: layers })}
          onChange={(gpuLayers) => choose({ gpuLayers })}
        />
      ) : null}
      <SettingsPickerRow
        mode={mode}
        label={uiText("localModels.customize.cache")}
        detail={uiText("localModels.customize.cacheDetail")}
        value={choices.cacheBits === 8 ? "8" : "16"}
        options={(["16", "8"] as const).map((bits) => ({
          value: bits,
          label: uiText("localModels.customize.bits", { bits })
        }))}
        onChange={(bits) => choose({ cacheBits: bits === "8" ? 8 : undefined })}
      />
      {setup.images ? (
        <SettingsToggleRow
          mode={mode}
          label={uiText("localModels.customize.images")}
          checked={choices.images !== false}
          onChange={(on) => choose({ images: kept(on, true) })}
        />
      ) : null}
      <StartOptionsRow {...props} />
    </SettingsCard>
  );
}
