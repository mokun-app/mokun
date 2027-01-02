/**
 * What the approval card says will happen: the runtime's preview text, an MCP
 * tool's arguments as a form, or, for a file edit, the change itself. A diff
 * replaces the preview, which only repeats tool and path.
 */

import { useMemo, type JSX, type ReactNode } from "react";
import type {
  PermissionFieldView,
  PermissionPresentationView
} from "../../application/interaction-store.js";
import { ScrollArea } from "../../ui/primitives/ScrollArea.js";
import { uiText } from "../../i18n/ui-text.js";
import {
  fontStacks,
  paletteFor,
  roleStyle,
  sizeStyle,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { splitDiffByFile, type DiffFile } from "../chat/tool-diff-rows.js";
import { ToolDiffView } from "../chat/ToolDiffView.js";
import { DiffStatBadges } from "../chat/TurnFilesChangedParts.js";
import { inlinePromptWellStyle } from "./inline-prompt-chrome.js";

/**
 * The box around what will run. Its text takes the room the window has and fades where it is
 * cut, so nobody allows lines without knowing that they are there. The fade sits inside the
 * border, which would fade with it. Short text never gives way; `long` text does, down to a few lines.
 */
function Well({
  mode,
  long,
  children
}: {
  mode: ThemeMode;
  long: boolean;
  children: ReactNode;
}): JSX.Element {
  return (
    <div
      className="cx-permission-subject"
      style={{ ...inlinePromptWellStyle(mode), ...(long ? { minHeight: 64 } : {}) }}
    >
      <ScrollArea tabIndex={0}>{children}</ScrollArea>
    </div>
  );
}

/**
 * The call's arguments as a read-only form: a label above each value, a long or
 * multi-line value in a monospaced block, nested fields indented under their group.
 */
function FieldList({
  mode,
  fields
}: {
  mode: ThemeMode;
  fields: readonly PermissionFieldView[];
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <Well mode={mode} long={fields.length > 1 || fields.some((field) => field.block)}>
      <dl
        data-selectable=""
        style={{ margin: 0, display: "flex", flexDirection: "column", gap: 8 }}
      >
        {fields.map((field, index) => (
          <div
            key={index}
            title={field.hint}
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 2,
              paddingLeft: field.depth * 12
            }}
          >
            <dt
              style={{
                ...sizeStyle("caption", "semibold"),
                color: field.value ? palette.inkMuted : palette.ink
              }}
            >
              {field.label}
            </dt>
            {field.value ? (
              <dd
                style={{
                  margin: 0,
                  color: palette.ink,
                  overflowWrap: "anywhere",
                  ...(field.block
                    ? {
                        fontFamily: fontStacks.mono,
                        ...sizeStyle("monoCaption"),
                        whiteSpace: "pre-wrap"
                      }
                    : roleStyle("bodySmall", "inherit"))
                }}
              >
                {field.value}
              </dd>
            ) : null}
          </div>
        ))}
      </dl>
    </Well>
  );
}

/**
 * Every file of the change, one after the other, in a region that takes the
 * height the card has left and scrolls, so the answers stay on screen.
 */
function ChangeList({ mode, files }: { mode: ThemeMode; files: readonly DiffFile[] }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <ScrollArea
      role="region"
      aria-label={uiText("chat.tool.diff")}
      // The dock is a live region; a whole diff must not be read out on arrival.
      aria-live="off"
      // Keyboard scrolling: not every webview focuses a scroller by itself.
      tabIndex={0}
      className="cx-permission-subject cx-permission-diff"
      style={{ minHeight: 64 }}
    >
      {files.map((file) => (
        <div
          key={file.path}
          role="group"
          aria-label={file.path}
          style={{ display: "flex", flexDirection: "column", gap: 4 }}
        >
          <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
            <span
              data-selectable=""
              style={{
                minWidth: 0,
                overflowWrap: "anywhere",
                ...sizeStyle("caption", "semibold"),
                color: palette.ink
              }}
            >
              {file.path}
            </span>
            {file.truncated ? null : (
              <DiffStatBadges mode={mode} additions={file.additions} deletions={file.deletions} />
            )}
          </div>
          <ToolDiffView mode={mode} diff={file.diff} />
        </div>
      ))}
    </ScrollArea>
  );
}

export function PermissionCallDetail({
  mode,
  presentation: { preview, fields, diff }
}: {
  mode: ThemeMode;
  presentation: PermissionPresentationView;
}): JSX.Element {
  const palette = paletteFor(mode);
  // A diff with nothing to show (binary content) leaves the preview in place.
  const files = useMemo(() => (diff ? splitDiffByFile(diff) : []), [diff]);
  const changes = files.length > 0;
  return (
    <>
      {preview !== undefined && fields ? (
        // Beside a form the preview is prose (why the call is asked), not a command to read.
        <p style={{ margin: 0, ...roleStyle("bodySmall", "inherit"), color: palette.inkSecondary }}>
          {preview}
        </p>
      ) : null}
      {fields ? <FieldList mode={mode} fields={fields} /> : null}
      {changes ? <ChangeList mode={mode} files={files} /> : null}
      {preview === undefined || fields || changes ? null : (
        <Well mode={mode} long={preview.includes("\n") || preview.length > 200}>
          <pre
            data-selectable=""
            style={{
              margin: 0,
              fontFamily: fontStacks.mono,
              ...sizeStyle("monoCaption"),
              color: palette.ink,
              whiteSpace: "pre-wrap",
              overflowWrap: "anywhere"
            }}
          >
            {preview}
          </pre>
        </Well>
      )}
    </>
  );
}
