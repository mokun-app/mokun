/**
 * Working-folder index state — Tauri
 * twin of the Mac chip ring + details popover. Renders `presentFolderIndex`
 * output only; the runtime owns every number.
 */

import { CheckBadge } from "../../ui/primitives/CheckBadge.js";
import { usePrefersReducedMotion } from "../../ui/accessibility/prefers-reduced-motion.js";
import { useState, type JSX } from "react";

import type {
  FolderIndexBadge,
  FolderIndexPresentation
} from "../../domain/folder-index-presentation.js";
import type { FolderTranscriptionPort } from "../../domain/folder-transcription.js";
import { Button } from "../../ui/primitives/Button.js";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  motion,
  weights,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { FolderTranscriptionSection } from "./FolderTranscriptionSection.js";
import { uiText } from "../../i18n/ui-text.js";

export function FolderIndexRing({
  mode,
  fraction,
  badge
}: {
  mode: ThemeMode;
  fraction: number;
  badge: FolderIndexBadge;
}): JSX.Element {
  const palette = paletteFor(mode);
  const reduceMotion = usePrefersReducedMotion();
  const size = 14;
  const r = 6;
  const circumference = 2 * Math.PI * r;
  const shown = badge.kind === "ready" ? 1 : Math.max(0.02, fraction);
  const color =
    badge.kind === "warning"
      ? palette.warning
      : badge.kind === "paused"
        ? palette.inkMuted
        : palette.accent;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 14 14"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <circle
        cx="7"
        cy="7"
        r={r}
        fill="none"
        stroke={withAlpha(palette.accentFill, 0.18)}
        strokeWidth="2"
      />
      <circle
        cx="7"
        cy="7"
        r={r}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - shown)}
        transform="rotate(-90 7 7)"
        style={reduceMotion ? undefined : { transition: `stroke-dashoffset ${motion.standard}` }}
      />
      {badge.kind === "ready" ? (
        <path
          d="M4.6 7.2l1.6 1.6 3.2-3.4"
          fill="none"
          stroke={color}
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : null}
      {badge.kind === "warning" ? (
        <path d="M7 4.2v3.4M7 9.6v.1" stroke={color} strokeWidth="1.5" strokeLinecap="round" />
      ) : null}
      {badge.kind === "paused" ? (
        <path d="M5.8 5v4M8.2 5v4" stroke={color} strokeWidth="1.3" strokeLinecap="round" />
      ) : null}
    </svg>
  );
}

/** Swift `FolderIndexBar`: thin accent progress track (also Customize › Index). */
export function FolderIndexBar({
  mode,
  fraction,
  label
}: {
  mode: ThemeMode;
  fraction: number;
  label: string;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(fraction * 100)}
      style={{
        height: 4,
        borderRadius: radii.tick,
        background: withAlpha(palette.inkMuted, 0.18),
        overflow: "hidden"
      }}
    >
      <div
        style={{
          width: `${Math.round(fraction * 100)}%`,
          height: "100%",
          background: palette.accent
        }}
      />
    </div>
  );
}

/** Swift `FolderIssueText`: the file that failed, then why (also Customize › Index). */
export function FolderIssueText({
  mode,
  file,
  message,
  messageLines
}: {
  mode: ThemeMode;
  file: string;
  message: string;
  messageLines?: number;
}): JSX.Element {
  const palette = paletteFor(mode);
  const clamp = messageLines
    ? ({
        display: "-webkit-box",
        WebkitLineClamp: messageLines,
        WebkitBoxOrient: "vertical",
        overflow: "hidden"
      } as const)
    : {};
  return (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div
        style={{
          ...sizeStyle("caption"),
          color: palette.ink,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap"
        }}
        title={file}
      >
        {file || uiText("chat.folderIndex.folder")}
      </div>
      <div style={{ color: palette.inkMuted, ...sizeStyle("caption"), ...clamp }}>{message}</div>
    </div>
  );
}

function FolderIndexStages({
  mode,
  stages
}: {
  mode: ThemeMode;
  stages: FolderIndexPresentation["stages"];
}): JSX.Element {
  const palette = paletteFor(mode);
  const muted = { color: palette.inkMuted, ...sizeStyle("caption") } as const;
  return (
    <ol
      style={{
        listStyle: "none",
        margin: 0,
        padding: 0,
        display: "flex",
        flexDirection: "column",
        gap: 6
      }}
    >
      {stages.map((stage) => (
        <li
          key={stage.id}
          aria-label={uiText("chat.folderIndex.stageLabel", {
            title: stage.title,
            state:
              stage.state === "done"
                ? uiText("chat.folderIndex.stateDone")
                : stage.state === "active"
                  ? uiText("chat.folderIndex.stateActive")
                  : uiText("chat.folderIndex.stateWaiting"),
            progress: stage.countText
          })}
          style={{ display: "flex", flexDirection: "column", gap: 4 }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span
              aria-hidden="true"
              style={{
                width: 14,
                textAlign: "center",
                color: stage.state === "pending" ? palette.inkMuted : palette.accent
              }}
            >
              {stage.state === "done" ? (
                <CheckBadge mode={mode} size={14} />
              ) : stage.state === "active" ? (
                "◌"
              ) : (
                "○"
              )}
            </span>
            <span style={{ flex: 1, color: palette.ink, fontWeight: weights.medium }}>
              {stage.title}
            </span>
            <span style={muted}>
              {stage.countText}
              {stage.durationText ? ` · ${stage.durationText}` : ""}
            </span>
          </div>
          {stage.state === "active" ? (
            <div style={{ paddingInlineStart: 24 }}>
              <FolderIndexBar
                mode={mode}
                fraction={stage.fraction}
                label={uiText("chat.folderIndex.stageProgress", { title: stage.title })}
              />
            </div>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

function FolderIndexWhy({
  mode,
  whyText
}: {
  mode: ThemeMode;
  whyText: string | null;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  const muted = { color: palette.inkMuted, ...sizeStyle("caption") } as const;
  const [showWhy, setShowWhy] = useState(false);
  if (!whyText) return null;
  return (
    <div>
      <button
        type="button"
        className="cx-chrome-btn"
        aria-expanded={showWhy}
        onClick={() => setShowWhy((v) => !v)}
        style={{
          ...sizeStyle("caption", "semibold"),
          color: palette.ink,
          margin: "0 -6px",
          padding: "2px 6px",
          borderRadius: radii.toolbarButton
        }}
      >
        {showWhy ? "▾" : "▸"} {uiText("chat.folderIndex.why")}
      </button>
      {showWhy ? <p style={{ ...muted, margin: "4px 0 0" }}>{whyText}</p> : null}
    </div>
  );
}

function FolderIndexErrors({
  mode,
  presentation,
  onOpenFile
}: {
  mode: ThemeMode;
  presentation: FolderIndexPresentation;
  onOpenFile?: ((relativePath: string) => void) | undefined;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  if (!(presentation.errors.length > 0)) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <div style={{ ...sizeStyle("caption", "semibold"), color: palette.warning }}>
        {uiText("chat.folderIndex.unreadable", { count: presentation.errorCount })}
      </div>
      {presentation.errors.map((error) => (
        <div
          key={error.file + error.message}
          style={{ display: "flex", alignItems: "center", gap: 8 }}
        >
          <FolderIssueText mode={mode} file={error.file} message={error.message} />
          {error.file && onOpenFile ? (
            <Button
              mode={mode}
              variant="secondary"
              onClick={() => onOpenFile(error.file)}
              size="compact"
            >
              {uiText("chat.common.open")}
            </Button>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function FolderIndexPartials({
  mode,
  presentation
}: {
  mode: ThemeMode;
  presentation: FolderIndexPresentation;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  const muted = { color: palette.inkMuted, ...sizeStyle("caption") } as const;
  if (!(presentation.partials.length > 0)) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <div style={{ ...sizeStyle("caption", "semibold"), color: palette.ink }}>
        {uiText("chat.folderIndex.partial", { count: presentation.partialCount })}
      </div>
      {presentation.partials.map((partial) => (
        <div key={partial.file + partial.message} style={{ minWidth: 0 }}>
          <div
            style={{
              ...sizeStyle("caption"),
              color: palette.ink,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap"
            }}
          >
            {partial.file || uiText("chat.folderIndex.folder")}
          </div>
          <div style={muted}>{partial.message}</div>
        </div>
      ))}
    </div>
  );
}

export function FolderIndexDetails({
  mode,
  presentation,
  onSetPaused,
  onOpenFile,
  transcription
}: {
  mode: ThemeMode;
  presentation: FolderIndexPresentation;
  onSetPaused?: ((paused: boolean) => void) | undefined;
  onOpenFile?: ((relativePath: string) => void) | undefined;
  transcription?: FolderTranscriptionPort | undefined;
}): JSX.Element {
  const palette = paletteFor(mode);
  const muted = { color: palette.inkMuted, ...sizeStyle("caption") } as const;
  return (
    <div
      role="region"
      aria-label={presentation.title}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 10,
        padding: "12px 14px",
        margin: "0 4px 6px",
        borderRadius: radii.control,
        border: `1px solid ${withAlpha(palette.accentFill, 0.22)}`,
        background: palette.panelBackground,
        ...sizeStyle("bodySmall")
      }}
    >
      <div>
        <div style={{ fontWeight: weights.semibold, color: palette.ink }}>{presentation.title}</div>
        <div style={muted}>{presentation.subtitle}</div>
        {presentation.statusLabel ? (
          <div
            data-testid="folder-index-status"
            style={{ ...muted, fontWeight: weights.semibold, marginTop: 2 }}
          >
            {presentation.statusLabel}
          </div>
        ) : null}
      </div>
      {presentation.notices.length > 0 ? (
        <ul
          data-testid="folder-index-notices"
          style={{
            margin: 0,
            padding: 0,
            listStyle: "none",
            display: "flex",
            flexDirection: "column",
            gap: 2,
            ...sizeStyle("caption"),
            color: palette.warning
          }}
        >
          {presentation.notices.map((notice) => (
            <li key={notice}>{notice}</li>
          ))}
        </ul>
      ) : null}
      {presentation.canPause || presentation.badge.kind !== "ready" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <FolderIndexBar
            mode={mode}
            fraction={presentation.fraction}
            label={uiText("chat.folderIndex.overallProgress")}
          />
          <div style={{ display: "flex", justifyContent: "space-between", ...muted }}>
            <span>{Math.floor(presentation.fraction * 100)} %</span>
            {presentation.etaText ? <span>{presentation.etaText}</span> : null}
          </div>
        </div>
      ) : null}
      <FolderIndexStages mode={mode} stages={presentation.stages} />
      {presentation.currentFile ? (
        <div
          style={{ ...muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
          title={presentation.currentFile}
        >
          {presentation.currentFile}
        </div>
      ) : null}
      <FolderIndexWhy mode={mode} whyText={presentation.whyText} />
      <FolderIndexErrors mode={mode} presentation={presentation} onOpenFile={onOpenFile} />
      <FolderIndexPartials mode={mode} presentation={presentation} />
      {transcription ? <FolderTranscriptionSection mode={mode} port={transcription} /> : null}
      {presentation.canPause && onSetPaused ? (
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <Button
            mode={mode}
            variant="secondary"
            onClick={() => onSetPaused(!presentation.isPaused)}
            size="compact"
          >
            {presentation.isPaused
              ? uiText("chat.folderIndex.resume")
              : uiText("chat.folderIndex.pause")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
