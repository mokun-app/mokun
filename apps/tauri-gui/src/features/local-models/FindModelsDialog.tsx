/**
 * "Find models": good picks for this computer or the results of a search on
 * Hugging Face on the left, the versions of the selected model with what each
 * takes here on the right.
 */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { ModalDivider, ModalSurface } from "../../ui/primitives/Dialog.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { SearchField } from "../../ui/primitives/TextField.js";
import { tierStyle } from "../../ui/theme/hierarchy.js";
import { paletteFor, roleStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { FindModelsDetail } from "./FindModelsDetail.js";
import { FindModelsRow } from "./FindModelsRow.js";
import { useFindModels, type FindModels } from "./use-find-models.js";
import type { LocalModels } from "./use-local-models.js";
import { useMakersOf, type ModelMakers } from "./use-model-makers.js";

/** @provenance design */
const SIZE = { width: 940, height: 640, list: 360 } as const;

/** In place of both sides: nothing was found, nothing fits, or the hub did not answer. */
function Nothing({ mode, find }: { mode: ThemeMode; find: FindModels }): JSX.Element {
  const button = (label: string, onClick: () => void): JSX.Element => (
    <Button mode={mode} size="compact" onClick={onClick}>
      {label}
    </Button>
  );
  if (find.searchError) {
    return (
      <EmptyState
        mode={mode}
        role="alert"
        glyph="warning"
        title={find.searchError}
        action={button(uiText("localModels.tryAgain"), find.searchAgain)}
      />
    );
  }
  return (
    <EmptyState
      mode={mode}
      glyph="magnifying-glass"
      title={uiText(find.hasResults ? "localModels.find.nothingFits" : "localModels.find.nothing")}
      {...(find.hasResults
        ? { action: button(uiText("localModels.find.showAll"), () => find.setOnlyFitting(false)) }
        : { text: uiText("localModels.find.nothingHint") })}
    />
  );
}

function ResultList({
  mode,
  find,
  makers
}: {
  mode: ThemeMode;
  find: FindModels;
  makers: ModelMakers;
}): JSX.Element {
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
      <ul
        style={{
          listStyle: "none",
          margin: 0,
          padding: 0,
          display: "grid",
          gridTemplateColumns: "minmax(0, 1fr)",
          gap: 2
        }}
      >
        {find.shown.map((result) => (
          <FindModelsRow
            key={result.repo}
            mode={mode}
            result={result}
            makers={makers}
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
  const find = useFindModels(local.actions, local.status?.account);
  useMakersOf(local.makers, find.shown);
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
        {find.shown.length === 0 && !find.searching ? (
          <Nothing mode={mode} find={find} />
        ) : (
          <>
            <ResultList mode={mode} find={find} makers={local.makers} />
            <FindModelsDetail mode={mode} find={find} local={local} onStarted={onClose} />
          </>
        )}
      </div>
    </ModalSurface>
  );
}
