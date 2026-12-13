/**
 * Skill detail file browser parts — Swift `SkillDetailView` file tree
 * (`SkillFileTreeRow`: 12 px indent per level, folders expanded by default,
 * accent 0.14 selection) and viewer (`fileToolbar` + `fileBody`: Markdown
 * Preview | Source, monospaced source, binary notice).
 */

import { Divider } from "../../ui/primitives/Divider.js";
import type { JSX } from "react";
import { useState } from "react";
import {
  fontStacks,
  paletteFor,
  withAlpha,
  type ThemeMode,
  radii,
  iconSizes,
  sizeStyle,
  weights
} from "../../ui/theme/tokens.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { MarkdownRenderer } from "../chat/MarkdownRenderer.js";
import {
  formatSkillFileSize,
  isMarkdownPath,
  skillFileGlyph,
  type SkillFileContent,
  type SkillFileNode
} from "./skill-files-model.js";
import { uiText } from "../../i18n/ui-text.js";
import { paddingBox } from "../../ui/theme/logical-box.js";

export function Centered({
  mode,
  title,
  message
}: {
  mode: ThemeMode;
  title: string;
  message?: string;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        padding: 24,
        textAlign: "center"
      }}
    >
      <span style={{ ...sizeStyle("body", "semibold"), color: palette.inkSecondary }}>{title}</span>
      {message ? (
        <span style={{ ...sizeStyle("bodySmall"), color: palette.inkMuted }}>{message}</span>
      ) : null}
    </div>
  );
}

export function SkillFileViewer({
  mode,
  file,
  renderMarkdown,
  onRenderMarkdown
}: {
  mode: ThemeMode;
  file: SkillFileContent;
  renderMarkdown: boolean;
  onRenderMarkdown: (value: boolean) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const markdown = isMarkdownPath(file.relativePath) && !file.isBinary;
  const segment = (value: boolean, label: string): JSX.Element => (
    <button
      type="button"
      aria-pressed={renderMarkdown === value}
      onClick={() => onRenderMarkdown(value)}
      style={{
        padding: "4px 10px",
        borderRadius: radii.segment,
        ...sizeStyle("caption", "medium"),
        color: renderMarkdown === value ? palette.ink : palette.inkSecondary,
        background: renderMarkdown === value ? palette.panelBackground : "transparent"
      }}
    >
      {label}
    </button>
  );
  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 16px" }}>
        <span style={{ color: palette.inkMuted, display: "inline-flex" }}>
          <PhosphorGlyph id={skillFileGlyph(file.relativePath)} size={iconSizes.inline} />
        </span>
        <span
          style={{
            flex: 1,
            minWidth: 0,
            fontFamily: fontStacks.mono,
            ...sizeStyle("body"),
            color: palette.inkSecondary,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis"
          }}
        >
          {file.relativePath}
        </span>
        {file.truncated ? (
          <span
            style={{ ...sizeStyle("bodySmall", "medium"), color: withAlpha(palette.danger, 0.8) }}
          >
            {uiText("skills.files.truncated")}
          </span>
        ) : null}
        {markdown ? (
          <span
            role="group"
            aria-label={uiText("skills.files.markdownView")}
            style={{
              display: "inline-flex",
              padding: 2,
              borderRadius: radii.row,
              background: palette.panelMuted
            }}
          >
            {segment(true, uiText("skills.files.preview"))}
            {segment(false, uiText("skills.files.source"))}
          </span>
        ) : null}
      </div>
      <Divider mode={mode} />
      {file.isBinary || file.content === null ? (
        <Centered
          mode={mode}
          title={uiText("skills.files.binaryTitle")}
          message={uiText("skills.files.binaryMessage", {
            path: file.relativePath,
            size: formatSkillFileSize(file.size)
          })}
        />
      ) : markdown && renderMarkdown ? (
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: 20 }}>
          <MarkdownRenderer mode={mode} text={file.content} />
        </div>
      ) : (
        <pre
          data-selectable=""
          style={{
            flex: 1,
            minHeight: 0,
            margin: 0,
            padding: 16,
            overflow: "auto",
            fontFamily: fontStacks.mono,
            ...sizeStyle("body"),
            color: palette.ink
          }}
        >
          {file.content}
        </pre>
      )}
    </>
  );
}

export function SkillFileTreeRow({
  mode,
  node,
  depth,
  selectedPath,
  onSelect
}: {
  mode: ThemeMode;
  node: SkillFileNode;
  depth: number;
  selectedPath: string | null;
  onSelect: (node: SkillFileNode) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [expanded, setExpanded] = useState(true);
  const selected = !node.isDirectory && node.relativePath === selectedPath;
  return (
    <div role="none">
      <button
        type="button"
        role="treeitem"
        aria-selected={selected}
        {...(node.isDirectory ? { "aria-expanded": expanded } : {})}
        onClick={() => (node.isDirectory ? setExpanded((value) => !value) : onSelect(node))}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          width: "100%",
          ...paddingBox("4px", `${6 + depth * 12}px`, `6px`),
          borderRadius: radii.segment,
          textAlign: "start",
          background: selected ? withAlpha(palette.accent, 0.14) : "transparent"
        }}
      >
        <span style={{ width: 10, display: "inline-flex", color: palette.inkMuted }}>
          {node.isDirectory ? (
            <PhosphorGlyph id={expanded ? "caret-down" : "caret-right"} size={iconSizes.tiny} />
          ) : null}
        </span>
        <span
          style={{
            display: "inline-flex",
            color: node.isDirectory ? withAlpha(palette.accent, 0.8) : palette.inkMuted
          }}
        >
          <PhosphorGlyph
            id={node.isDirectory ? "folder" : skillFileGlyph(node.name)}
            size={iconSizes.inline}
          />
        </span>
        <span
          style={{
            ...sizeStyle("body"),
            fontWeight: selected ? weights.medium : weights.regular,
            color: selected ? palette.ink : palette.inkSecondary,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis"
          }}
        >
          {node.name}
        </span>
      </button>
      {node.isDirectory && expanded
        ? (node.children ?? []).map((child) => (
            <SkillFileTreeRow
              key={child.relativePath}
              mode={mode}
              node={child}
              depth={depth + 1}
              selectedPath={selectedPath}
              onSelect={onSelect}
            />
          ))
        : null}
    </div>
  );
}
