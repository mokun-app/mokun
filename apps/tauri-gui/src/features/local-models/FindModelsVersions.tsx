/** The versions of the model selected in "Find models": how exact each is, its size and what it takes here. */

import { useId, type CSSProperties, type JSX, type ReactNode } from "react";
import type { LocalVersionRow } from "@mokun/runtime/ipc/browser";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import {
  iconSizes,
  paletteFor,
  radii,
  sizeStyle,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { SettingsAccentLink } from "../settings/settings-controls.js";
import { versionName, versionNote } from "./find-models-words.js";
import { diskSize, memoryOf, memorySize } from "./local-model-text.js";
import { FitLabel } from "./LocalModelParts.js";
import type { FindModels } from "./use-find-models.js";

/** The columns the heading and the rows of the version table share. @provenance design */
const COLUMNS: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "16px minmax(0, 1fr) 64px 100px 96px",
  alignItems: "center",
  columnGap: 12,
  padding: "0 14px"
};

function VersionRow({
  mode,
  version,
  group,
  selected,
  recommended,
  fullName,
  onChoose
}: {
  mode: ThemeMode;
  version: LocalVersionRow;
  group: string;
  selected: boolean;
  recommended: boolean;
  fullName: boolean;
  onChoose: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const note = versionNote(version, recommended);
  const highlight = recommended && !version.installed;
  return (
    <label
      style={{
        ...COLUMNS,
        minHeight: 52,
        ...sizeStyle("bodySmall"),
        fontVariantNumeric: "tabular-nums",
        color: palette.ink,
        background: selected ? withAlpha(palette.accentFill, 0.14) : undefined
      }}
    >
      <input
        type="radio"
        name={group}
        checked={selected}
        onChange={onChoose}
        style={{ width: 16, height: 16, margin: 0, accentColor: palette.accentFill }}
      />
      <span style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
        <span style={{ ...sizeStyle("bodySmall", "semibold"), overflowWrap: "anywhere" }}>
          {versionName(version, fullName)}
        </span>
        {note ? (
          <span
            style={{
              ...sizeStyle("caption"),
              color: highlight ? palette.accent : palette.inkMuted
            }}
          >
            {note}
          </span>
        ) : null}
      </span>
      <span>{diskSize(version.downloadBytes)}</span>
      <span>{version.memory ? memorySize(memoryOf(version.memory)) : "–"}</span>
      <span>{version.fit ? <FitLabel mode={mode} fit={version.fit} /> : null}</span>
    </label>
  );
}

function VersionTable({ mode, find }: { mode: ThemeMode; find: FindModels }): JSX.Element {
  const palette = paletteFor(mode);
  const group = useId();
  const total = find.repository?.versions.length ?? 0;
  const line = `1px solid ${withAlpha(palette.borderSoft, 0.9)}`;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div
        aria-hidden="true"
        style={{ ...COLUMNS, minHeight: 16, ...sizeStyle("caption"), color: palette.inkMuted }}
      >
        <span />
        <span>{uiText("localModels.quality")}</span>
        <span>{uiText("localModels.find.size")}</span>
        <span>{uiText("localModels.memory")}</span>
        <span>{find.measuring ? <Spinner /> : null}</span>
      </div>
      <div
        role="radiogroup"
        aria-label={uiText("localModels.quality")}
        aria-busy={find.measuring}
        style={{
          borderRadius: radii.card,
          border: line,
          background: palette.panelBackground,
          overflow: "hidden"
        }}
      >
        {find.versions.map((version, index) => (
          <div key={version.version} style={index > 0 ? { borderTop: line } : undefined}>
            <VersionRow
              mode={mode}
              version={version}
              group={group}
              selected={version.version === find.version?.version}
              recommended={version.version === find.repository?.recommended}
              fullName={find.showsAll}
              onChoose={() => find.chooseVersion(version.version)}
            />
          </div>
        ))}
      </div>
      {find.showsAll || total > find.versions.length ? (
        <SettingsAccentLink
          mode={mode}
          label={
            find.showsAll
              ? uiText("onboarding.model.showFewer")
              : uiText("localModels.find.allVersions", { number: total })
          }
          onClick={() => find.setShowsAll(!find.showsAll)}
        />
      ) : null}
    </div>
  );
}

export function FindModelsVersions({
  mode,
  find
}: {
  mode: ThemeMode;
  find: FindModels;
}): JSX.Element {
  const palette = paletteFor(mode);
  const line = (children: ReactNode): JSX.Element => (
    <div
      role="status"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        ...sizeStyle("bodySmall"),
        color: palette.inkSecondary
      }}
    >
      {children}
    </div>
  );
  if (find.versionsError) {
    return (
      <InlineError mode={mode} size="body">
        {find.versionsError}
      </InlineError>
    );
  }
  if (!find.repository) {
    return line(
      <>
        <Spinner />
        {uiText("localModels.find.reading")}
      </>
    );
  }
  if (find.repository.gated) {
    return line(
      <>
        <PhosphorGlyph id="lock" size={iconSizes.control} />
        {uiText("localModels.failure.gated")}
      </>
    );
  }
  return <VersionTable mode={mode} find={find} />;
}
