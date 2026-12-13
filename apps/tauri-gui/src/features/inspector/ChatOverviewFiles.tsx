/**
 * Files section pieces of the chat Overview (Swift `ChatOverviewPanel`
 * `filesSection` + `OverviewSearchField`): the filter field shown past eight
 * files, the grouped file rows (group titles only when more than one
 * group is present) and the project-library rows.
 */

import { SearchField } from "../../ui/primitives/TextField.js";
import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import type { ArtifactEntry } from "../../application/artifact-catalog.js";
import { PanelGroupLabel } from "../../ui/primitives/PanelList.js";
import { paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import type { ArtifactDetailActions } from "./ArtifactDetail.js";
import { ArtifactTile } from "./ArtifactTile.js";
import { overviewFileGroups, overviewLibraryFiles } from "./chat-overview-model.js";

export function FilterField({
  mode,
  value,
  onChange
}: {
  mode: ThemeMode;
  value: string;
  onChange: (value: string) => void;
}): JSX.Element {
  return (
    <SearchField
      mode={mode}
      fluid
      aria-label={uiText("inspector.files.filter")}
      placeholder={uiText("inspector.files.filter")}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onClear={() => onChange("")}
    />
  );
}

/** Tile callbacks shared by this chat's groups and the project library. */
export interface TileGridActions {
  canvasPath: string | null;
  sessionId: ArtifactDetailActions["sessionId"];
  loader: ArtifactDetailActions["loader"];
  onActivate: (entry: ArtifactEntry) => void;
  onOpen: ArtifactDetailActions["onOpen"];
  onReveal: ArtifactDetailActions["onReveal"];
  revealLabel: string | undefined;
  onPromote: ArtifactDetailActions["onPromote"];
  onOpenInDesign: ((entry: ArtifactEntry) => void) | undefined;
  onRemoveFromLibrary: ArtifactDetailActions["onRemoveFromLibrary"];
}

function TileGrid({
  mode,
  label,
  files,
  actions
}: {
  mode: ThemeMode;
  label: string;
  files: ArtifactEntry[];
  actions: TileGridActions;
}): JSX.Element {
  return (
    <ul
      aria-label={label}
      style={{
        listStyle: "none",
        margin: 0,
        padding: 0,
        display: "flex",
        flexDirection: "column"
      }}
    >
      {files.map((entry) => (
        <li key={entry.path} style={{ display: "flex", minWidth: 0 }}>
          <ArtifactTile
            mode={mode}
            entry={entry}
            inCanvas={actions.canvasPath === entry.path}
            sessionId={actions.sessionId}
            loader={actions.loader}
            onActivate={actions.onActivate}
            onOpen={actions.onOpen}
            onReveal={actions.onReveal}
            revealLabel={actions.revealLabel}
            onPromote={actions.onPromote}
            onOpenInDesign={actions.onOpenInDesign}
            onRemoveFromLibrary={actions.onRemoveFromLibrary}
          />
        </li>
      ))}
    </ul>
  );
}

function NoMatch({ mode, query }: { mode: ThemeMode; query: string }): JSX.Element {
  return (
    <span style={{ ...sizeStyle("caption"), color: paletteFor(mode).inkMuted }}>
      {uiText("inspector.files.noMatch", { query })}
    </span>
  );
}

/** This chat's groups (Created · Skill output · Uploaded); titles only when several show. */
export function FileGroups({
  mode,
  artifacts,
  query,
  actions
}: {
  mode: ThemeMode;
  artifacts: ArtifactEntry[];
  query: string;
  actions: TileGridActions;
}): JSX.Element {
  const groups = overviewFileGroups(artifacts, query);
  if (groups.length === 0) return <NoMatch mode={mode} query={query} />;
  const titled = groups.length > 1;
  return (
    <>
      {groups.map((group) => (
        <div key={group.id} style={{ display: "flex", flexDirection: "column" }}>
          {titled ? <PanelGroupLabel mode={mode} title={group.title} /> : null}
          <TileGrid
            mode={mode}
            label={titled ? group.title : uiText("inspector.overview.files")}
            files={group.files}
            actions={actions}
          />
        </div>
      ))}
    </>
  );
}

/** Project-library files — shared by every chat of the project. */
export function LibraryFiles({
  mode,
  artifacts,
  query,
  actions
}: {
  mode: ThemeMode;
  artifacts: ArtifactEntry[];
  query: string;
  actions: TileGridActions;
}): JSX.Element {
  const files = overviewLibraryFiles(artifacts, query);
  if (files.length === 0) return <NoMatch mode={mode} query={query} />;
  return (
    <TileGrid
      mode={mode}
      label={uiText("inspector.files.libraryFiles")}
      files={files}
      actions={actions}
    />
  );
}
