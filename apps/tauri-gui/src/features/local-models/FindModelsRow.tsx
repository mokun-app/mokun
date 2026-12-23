/** One model in the list of "Find models": who made it, what it can do and how many people use it. */

import type { CSSProperties, JSX } from "react";
import type { LocalSearchRow } from "@mokun/runtime/ipc/browser";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { iconSizes, paletteFor, radii, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { compactNumber } from "../chat/ComposerContextPopover.js";
import { abilitiesOf, downloadsText, originText } from "./find-models-words.js";
import { FitLabel } from "./LocalModelParts.js";
import { ModelMakerLogo } from "./ModelMakerLogo.js";
import type { ModelMakers } from "./use-model-makers.js";

const oneLine: CSSProperties = {
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap"
};

/** What decides whether it is worth a look: that it cannot run or be had here, else how many use it. */
function Standing({
  mode,
  result
}: {
  mode: ThemeMode;
  result: LocalSearchRow;
}): JSX.Element | null {
  const [packing] = result.packings;
  if (result.fit === "tooLarge") return <FitLabel mode={mode} fit="tooLarge" />;
  if (!packing) return null;
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        flexShrink: 0,
        fontVariantNumeric: "tabular-nums"
      }}
      {...(packing.gated ? {} : { title: downloadsText(packing.downloads) })}
    >
      <PhosphorGlyph id={packing.gated ? "lock" : "arrow-line-down"} size={iconSizes.caption} />
      {packing.gated ? uiText("localModels.find.needsAccess") : compactNumber(packing.downloads)}
    </span>
  );
}

export function FindModelsRow({
  mode,
  result,
  makers,
  selected,
  onSelect
}: {
  mode: ThemeMode;
  result: LocalSearchRow;
  makers: ModelMakers;
  selected: boolean;
  onSelect: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <li>
      <button
        type="button"
        aria-current={selected || undefined}
        className={selected ? undefined : "cx-hover-row"}
        onClick={onSelect}
        style={{
          display: "flex",
          gap: 10,
          width: "100%",
          padding: "8px 10px",
          borderRadius: radii.row,
          textAlign: "start",
          ...(selected ? { background: palette.rowSelectedFill } : {})
        }}
      >
        <ModelMakerLogo mode={mode} maker={result.maker} model={result.name} makers={makers} />
        <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
          <span style={{ display: "flex", alignItems: "center", gap: 8, color: palette.inkMuted }}>
            <span
              style={{ flex: 1, ...sizeStyle("body", "semibold"), color: palette.ink, ...oneLine }}
            >
              {result.name}
            </span>
            {abilitiesOf(result).map(({ id, glyph, title }) => (
              <span
                key={id}
                role="img"
                aria-label={title}
                title={title}
                style={{ display: "inline-flex", flexShrink: 0 }}
              >
                <PhosphorGlyph id={glyph} size={iconSizes.inline} />
              </span>
            ))}
          </span>
          {result.description ? (
            <span style={{ ...sizeStyle("bodySmall"), color: palette.inkSecondary, ...oneLine }}>
              {result.description}
            </span>
          ) : null}
          <span
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              ...sizeStyle("caption"),
              color: palette.inkMuted
            }}
          >
            <span style={{ flex: 1, ...oneLine }}>{originText(result, makers, Date.now())}</span>
            <Standing mode={mode} result={result} />
          </span>
        </span>
      </button>
    </li>
  );
}
