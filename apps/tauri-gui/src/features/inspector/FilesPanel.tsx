/**
 * The uncommitted files beside the chat (Swift `WorkspaceChangesPanel`): a header ("N changed
 * files" + commits + refresh), then one row per file. The list navigates: a click shows the file in the
 * changes column, and the row whose file the column stands at is marked.
 */

import type { JSX } from "react";
import type { WorkspaceChanges } from "../../application/inspector-store.js";
import { uiText } from "../../i18n/ui-text.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { useArrivals } from "../../ui/primitives/use-arrivals.js";
import { DiffFileRow } from "./ChangesFileRow.js";
import { UncommittedFilesHeader, WorkspaceChangesContent } from "./WorkspaceChangesStates.js";

export interface FilesPanelProps {
  mode: ThemeMode;
  changes: WorkspaceChanges;
  /** The file the open changes column stands at. */
  shownPath: string | null;
  onShowFile: (path: string) => void;
  onShowCommits: () => void;
}

const FILE_ITEM = "cx-file-item";
const ENTERING_ITEM = "cx-row-in cx-file-item";

export function FilesPanel({
  mode,
  changes,
  shownPath,
  onShowFile,
  onShowCommits
}: FilesPanelProps): JSX.Element {
  const { files } = changes;
  const arrived = useArrivals(files.map((file) => file.id));
  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: 0, height: "100%" }}>
      <UncommittedFilesHeader mode={mode} changes={changes} onShowCommits={onShowCommits} />
      <WorkspaceChangesContent mode={mode} changes={changes}>
        <ul
          aria-label={uiText("inspector.changes.files")}
          style={{
            listStyle: "none",
            margin: 0,
            padding: 10,
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: 4
          }}
        >
          {files.map((file) => (
            <li key={file.id} className={arrived.has(file.id) ? ENTERING_ITEM : FILE_ITEM}>
              <DiffFileRow
                mode={mode}
                file={file}
                isSelected={file.path === shownPath}
                onSelect={() => onShowFile(file.path)}
              />
            </li>
          ))}
        </ul>
      </WorkspaceChangesContent>
    </div>
  );
}
