/**
 * "Find models": good picks for this computer or the results of a search on
 * Hugging Face on the left, the versions of the selected model with what each
 * takes here on the right.
 */

import type { JSX } from "react";
import type { LocalSearchRow } from "@mokun/runtime/ipc/browser";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { ModalDivider, ModalSurface } from "../../ui/primitives/Dialog.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { SearchField } from "../../ui/primitives/TextField.js";
import { tierStyle } from "../../ui/theme/hierarchy.js";
import {
  iconSizes,
  paletteFor,
  radii,
  roleStyle,
  sizeStyle,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { FindModelsDetail } from "./FindModelsDetail.js";
import { FitLabel } from "./LocalModelParts.js";
import { useFindModels, type FindModels } from "./use-find-models.js";
import type { LocalModels } from "./use-local-models.js";

/** @provenance design */
const SIZE = { width: 940, height: 640, list: 332 } as const;

function ResultRow({
  mode,
  result,
  selected,
  onSelect
}: {
  mode: ThemeMode;
  result: LocalSearchRow;
  selected: boolean;
  onSelect: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const oneLine = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;
  return (
    <li>
      <button
        type="button"
        aria-current={selected || undefined}
        className={selected ? undefined : "cx-hover-row"}
        onClick={onSelect}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          width: "100%",
          padding: "8px 12px",
          borderRadius: radii.row,
          textAlign: "start",
          ...(selected ? { background: palette.rowSelectedFill } : {})
        }}
      >
        <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
          <span style={{ ...sizeStyle("body", "semibold"), color: palette.ink, ...oneLine }}>
            {result.name}
          </span>
          <span style={{ ...sizeStyle("caption"), color: palette.inkMuted, ...oneLine }}>
            {result.packer}
          </span>
        </span>
        {result.images ? (
          <span
            role="img"
            aria-label={uiText("localModels.find.images")}
            title={uiText("localModels.find.images")}
            style={{ display: "inline-flex", color: palette.inkMuted }}
          >
            <PhosphorGlyph id="eye" size={iconSizes.control} />
          </span>
        ) : null}
        {result.fit === "tooLarge" ? <FitLabel mode={mode} fit="tooLarge" /> : null}
      </button>
    </li>
  );
}

function NothingFound({ mode, find }: { mode: ThemeMode; find: FindModels }): JSX.Element {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 10,
        padding: "24px 12px",
        ...sizeStyle("body", "semibold"),
        color: paletteFor(mode).ink
      }}
    >
      {uiText(find.hasResults ? "localModels.find.nothingFits" : "localModels.find.nothing")}
      {find.hasResults ? (
        <Button mode={mode} size="compact" onClick={() => find.setOnlyFitting(false)}>
          {uiText("localModels.find.showAll")}
        </Button>
      ) : null}
    </div>
  );
}

function ResultList({ mode, find }: { mode: ThemeMode; find: FindModels }): JSX.Element {
  const heading = uiText(find.isAnswer ? "localModels.find.results" : "localModels.find.goodPicks");
  return (
    <nav
      aria-label={heading}
      aria-busy={find.searching}
      style={{
        width: SIZE.list,
        flexShrink: 0,
        overflowY: "auto",
        padding: "10px 8px",
        borderInlineEnd: `1px solid ${paletteFor(mode).borderSoft}`
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "6px 12px"
        }}
      >
        <h3 style={{ margin: 0, ...tierStyle(mode, "group") }}>{heading}</h3>
        {find.searching ? <Spinner /> : null}
      </div>
      {find.searchError ? (
        <InlineError mode={mode} size="body" margin="0 12px">
          {find.searchError}
        </InlineError>
      ) : find.shown.length === 0 && !find.searching ? (
        <NothingFound mode={mode} find={find} />
      ) : null}
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 2 }}>
        {find.shown.map((result) => (
          <ResultRow
            key={result.repo}
            mode={mode}
            result={result}
            selected={result.repo === find.selected?.repo}
            onSelect={() => find.select(result.repo)}
          />
        ))}
      </ul>
    </nav>
  );
}

export function FindModelsDialog({
  mode,
  local,
  onClose
}: {
  mode: ThemeMode;
  local: LocalModels;
  onClose: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const find = useFindModels(local.actions);
  const title = uiText("localModels.findModels");
  return (
    <ModalSurface
      mode={mode}
      label={title}
      onDismiss={onClose}
      initialFocus={(panel) => panel.querySelector("input")}
      panelStyle={{
        width: `min(${SIZE.width}px, calc(100vw - 48px))`,
        height: `min(${SIZE.height}px, calc(100vh - 48px))`,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden"
      }}
    >
      <header
        style={{ display: "flex", flexDirection: "column", gap: 16, padding: "20px 24px 16px" }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <h2 style={{ margin: 0, ...roleStyle("modalTitle"), color: palette.ink }}>{title}</h2>
          <Button mode={mode} size="compact" onClick={onClose}>
            {uiText("localModels.find.close")}
          </Button>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <SearchField
            mode={mode}
            aria-label={uiText("localModels.find.search")}
            placeholder={uiText("localModels.find.placeholder")}
            value={find.query}
            onChange={(event) => find.setQuery(event.target.value)}
            onClear={() => find.setQuery("")}
            style={{ flex: 1, minWidth: 0 }}
          />
          <SegmentedControl
            mode={mode}
            scale="settings"
            label={uiText("localModels.models")}
            value={find.onlyFitting ? "fitting" : "all"}
            onChange={(value) => find.setOnlyFitting(value === "fitting")}
            segments={[
              {
                value: "fitting",
                label: uiText("localModels.find.fitsHere"),
                title: uiText("localModels.find.fitsHere")
              },
              {
                value: "all",
                label: uiText("localModels.find.all"),
                title: uiText("localModels.find.all")
              }
            ]}
          />
        </div>
      </header>
      <ModalDivider mode={mode} />
      <div style={{ flex: 1, minHeight: 0, display: "flex" }}>
        <ResultList mode={mode} find={find} />
        <FindModelsDetail mode={mode} find={find} local={local} onStarted={onClose} />
      </div>
    </ModalSurface>
  );
}
