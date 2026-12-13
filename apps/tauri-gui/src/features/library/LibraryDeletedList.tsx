/**
 * The project's recently-deleted files: what each was, where it came from, when it went and until
 * when the runtime keeps it, with Restore and Delete now. The retention is the runtime's (`expiresAt`).
 */

import { chatDisplayTitle } from "../../application/session-title.js";
import { useState, type JSX } from "react";
import { artifactKindIcon, artifactKindOf, artifactKindTint } from "../../domain/artifact-kind.js";
import { formatLocale } from "../../domain/ui-locale.js";
import { knowledgeRelativeTime } from "../../domain/knowledge-index-presentation.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { AlertDialog } from "../../ui/primitives/AlertDialog.js";
import { Button } from "../../ui/primitives/Button.js";
import { Divider } from "../../ui/primitives/Divider.js";
import {
  iconSizes,
  paletteFor,
  radii,
  sizeStyle,
  tileSizes,
  tintColor,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import type { DeletedFile } from "./deleted-files-model.js";
import { libraryOriginText } from "./library-origin.js";

const COLUMNS = `${tileSizes.md}px minmax(120px, 1fr) minmax(90px, 190px) 84px minmax(120px, 190px) 196px`;

export interface LibraryDeletedListProps {
  mode: ThemeMode;
  files: readonly DeletedFile[];
  /** Chat titles by chat id, for the files a chat kept. */
  chatTitles: ReadonlyMap<string, string>;
  busy: boolean;
  onRestore: (file: DeletedFile) => void;
  onPurge: (file: DeletedFile) => Promise<void>;
}

function fromOf(file: DeletedFile, titles: ReadonlyMap<string, string>): string | null {
  const origin =
    file.origin ?? (file.keptBy ? { kind: "chat" as const, sessionId: file.keptBy } : undefined);
  const chat = origin?.kind === "chat" ? origin.sessionId : null;
  return libraryOriginText(origin, chat ? chatDisplayTitle(titles.get(chat)) : null);
}

export function LibraryDeletedList(props: LibraryDeletedListProps): JSX.Element {
  const { mode } = props;
  const palette = paletteFor(mode);
  const [candidate, setCandidate] = useState<DeletedFile | null>(null);
  const cell = { ...sizeStyle("caption"), color: palette.inkMuted, minWidth: 0 } as const;
  const ellipsis = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;
  return (
    <>
      <ul
        style={{
          listStyle: "none",
          margin: 0,
          padding: 0,
          border: `1px solid ${palette.borderSoft}`,
          borderRadius: radii.cluster,
          overflow: "hidden"
        }}
      >
        {props.files.map((file, index) => {
          const kind = artifactKindOf(file.name);
          const tint = tintColor(mode, artifactKindTint(kind));
          const date = new Date(file.expiresAt).toLocaleDateString(formatLocale, {
            dateStyle: "medium"
          });
          return (
            <li key={file.id}>
              {index > 0 ? <Divider mode={mode} /> : null}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: COLUMNS,
                  alignItems: "center",
                  columnGap: 12,
                  padding: "8px 12px"
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: tileSizes.md,
                    height: tileSizes.md,
                    borderRadius: radii.tile,
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: tint,
                    background: withAlpha(tint, 0.12)
                  }}
                >
                  <PhosphorGlyph id={artifactKindIcon(kind)} size={iconSizes.control} />
                </span>
                <span style={{ ...sizeStyle("body", "medium"), color: palette.ink, ...ellipsis }}>
                  {file.name}
                </span>
                <span style={{ ...cell, ...ellipsis }}>{fromOf(file, props.chatTitles) ?? ""}</span>
                <span style={{ ...cell, ...ellipsis }}>
                  {knowledgeRelativeTime(file.deletedAt, Date.now())}
                </span>
                <span style={{ ...cell, ...ellipsis }}>
                  {uiText("library.deletedForGood", { date })}
                </span>
                <span style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                  <Button
                    mode={mode}
                    size="compact"
                    disabled={props.busy}
                    onClick={() => props.onRestore(file)}
                  >
                    {uiText("library.restore")}
                  </Button>
                  <Button
                    mode={mode}
                    size="compact"
                    variant="danger"
                    disabled={props.busy}
                    onClick={() => setCandidate(file)}
                  >
                    {uiText("library.deleteNow")}
                  </Button>
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      {candidate ? (
        <AlertDialog
          mode={mode}
          title={uiText("library.purgeTitle", { name: candidate.name })}
          message={uiText("library.purgeMessage")}
          onDismiss={() => setCandidate(null)}
          actions={[
            { label: uiText("library.cancel"), role: "cancel", onSelect: () => setCandidate(null) },
            {
              label: uiText("library.purgeConfirm"),
              role: "destructive",
              actionId: "library.remove",
              onSelect: () => {
                const file = candidate;
                setCandidate(null);
                void props.onPurge(file);
              }
            }
          ]}
        />
      ) : null}
    </>
  );
}
