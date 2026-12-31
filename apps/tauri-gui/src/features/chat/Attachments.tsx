/**
 * Pending-attachment chips of the composer's context strip.
 *
 * Chips render the runtime-classified draft: image thumbnail (object URL of
 * an in-memory source) or a kind/media-class glyph, an upload state, the
 * runtime `limited` warning as the chip's warning tone, and errors with Retry
 * (when the local source is retained) or Remove. Uploads, ids and errors are
 * owned by `attachment-controller.ts`; this view only dispatches.
 */

import { useState, type JSX } from "react";
import type { AttachmentDraft } from "../../application/attachment-store.js";
import type {
  NativeAttachmentGrant,
  ProvisionalReference
} from "../../application/attachment-controller.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  fontStacks,
  iconSizes,
  paletteFor,
  radii,
  sizeStyle,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { documentChipIcon, middleTruncate } from "./document-chip.js";
import { chipStyle } from "../../ui/primitives/Chip.js";
import { ReferenceChip } from "./ReferenceChip.js";
import { uiText } from "../../i18n/ui-text.js";

/** Composer attachment commands the chat view dispatches to. */
export interface ChatAttachmentActions {
  attachFiles: (files: File[]) => void;
  reject: (label: string, reason: string) => void;
  retry: (clientId: string) => void;
  remove: (clientId: string) => void;
  /**
   * An attachment the runtime already admitted (browser element pick, an
   * `attach`-shaped result) becomes a ready chip; returns why it could not.
   */
  adoptAdmitted: (result: unknown) => { ok: true } | { ok: false; reason: string };
  /**
   * The pick the Design tab holds, shown as a reference chip before the runtime has admitted it: it is
   * admitted when a message is sent, replaced by the next pick, gone with `null`.
   */
  setProvisional?: ((entry: ProvisionalReference | null) => void) | undefined;
  /** Native bridge: multi-file picker + OS drops deliver grants, never paths. */
  native?: {
    pick: () => void;
    attachGrants: (grants: NativeAttachmentGrant[]) => void;
  };
}

/** Read a file as base64 (no data-URL prefix) for inline `attach {data}`. */
export function readFileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = typeof reader.result === "string" ? reader.result : "";
      const marker = url.indexOf(",");
      resolve(marker === -1 ? "" : url.slice(marker + 1));
    };
    reader.onerror = () => reject(new Error(uiText("chat.attachments.readFailed")));
    reader.readAsDataURL(file);
  });
}

/** Glyph for a draft: runtime kind / media class first, filename last. */
export function attachmentDraftIcon(draft: AttachmentDraft): string {
  const summary = draft.summary;
  if (summary?.kind === "image" || summary?.mediaClass === "image") return "image";
  switch (summary?.mediaClass) {
    case "tabular":
      return "table";
    case "audio":
      return "music-notes";
    case "archive":
    case "video":
    case "binary":
      return "file";
    default:
      return summary ? documentChipIcon(summary.label) : "paperclip";
  }
}

export interface AttachmentsProps {
  mode: ThemeMode;
  drafts: AttachmentDraft[];
  onRetry: (clientId: string) => void;
  onRemove: (clientId: string) => void;
}

function ChipButton({
  label,
  glyph,
  text,
  onClick
}: {
  label: string;
  glyph: string;
  text?: string;
  onClick: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        padding: "2px 4px",
        margin: "0 -2px",
        borderRadius: radii.segment,
        color: "inherit",
        ...sizeStyle("caption")
      }}
    >
      <PhosphorGlyph id={glyph} size={iconSizes.caption} />
      {text ? <span>{text}</span> : null}
    </button>
  );
}

/** The draft's name; one made from text opens that text. */
function AttachmentName(props: {
  mode: ThemeMode;
  draft: AttachmentDraft;
  /** The chip's tone colors the name. */
  inherit: boolean;
}): JSX.Element {
  const { mode, draft } = props;
  const [text, setText] = useState<string | null>(null);
  const style = { maxWidth: 160, color: props.inherit ? "inherit" : paletteFor(mode).ink };
  const name = middleTruncate(draft.label, 24);
  const source = draft.text;
  if (!source) {
    return (
      <span className="cx-bar-text" style={style}>
        {name}
      </span>
    );
  }
  return (
    <>
      <button
        type="button"
        className="cx-bar-text"
        aria-label={uiText("chat.attachments.openNamed", { name: draft.label })}
        onClick={() => void source.text().then(setText)}
        style={style}
      >
        {name}
      </button>
      {text === null ? null : (
        <Dialog mode={mode} title={draft.label} onClose={() => setText(null)}>
          <pre
            style={{
              margin: 0,
              fontFamily: fontStacks.mono,
              ...sizeStyle("monoCaption"),
              whiteSpace: "pre-wrap",
              overflowWrap: "anywhere",
              userSelect: "text"
            }}
          >
            {text}
          </pre>
        </Dialog>
      )}
    </>
  );
}

function AttachmentChip({
  mode,
  draft,
  onRetry,
  onRemove
}: {
  mode: ThemeMode;
  draft: AttachmentDraft;
} & Pick<AttachmentsProps, "onRetry" | "onRemove">): JSX.Element {
  const palette = paletteFor(mode);
  const limitation = draft.summary?.status === "limited" ? draft.summary.limitation : null;
  const failed = draft.status === "error";
  const tone = failed ? "danger" : limitation ? "warning" : "neutral";
  return (
    <li
      data-status={draft.status}
      title={limitation?.message ?? draft.error ?? draft.label}
      className="cx-ctx-chip"
      style={{ ...chipStyle(mode, { tone: tone }), listStyle: "none" }}
    >
      {draft.previewUrl ? (
        <img
          src={draft.previewUrl}
          alt=""
          aria-hidden="true"
          style={{
            width: 24,
            height: 24,
            objectFit: "cover",
            borderRadius: radii.segment,
            marginInlineStart: -4
          }}
        />
      ) : (
        <span
          aria-hidden="true"
          data-glyph={attachmentDraftIcon(draft)}
          style={{
            width: 24,
            height: 24,
            marginInlineStart: -4,
            borderRadius: radii.segment,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            background: palette.chromeFill,
            color: palette.inkSecondary
          }}
        >
          <PhosphorGlyph id={attachmentDraftIcon(draft)} size={iconSizes.caption} />
        </span>
      )}
      <AttachmentName mode={mode} draft={draft} inherit={failed || Boolean(limitation)} />
      {draft.status === "uploading" ? (
        <span role="status" style={{ color: palette.inkMuted }}>
          {uiText("chat.attachments.uploading")}
        </span>
      ) : null}
      {limitation ? (
        <span
          aria-label={uiText("chat.attachments.limited", { message: limitation.message })}
          style={{ display: "inline-flex" }}
        >
          <PhosphorGlyph id="warning" size={iconSizes.caption} />
        </span>
      ) : null}
      {failed ? (
        <span role="alert" className="cx-bar-text" style={{ maxWidth: 160 }}>
          {draft.error ?? uiText("chat.attachments.uploadFailed")}
        </span>
      ) : null}
      {failed && draft.retryable ? (
        <ChipButton
          label={uiText("chat.attachments.retryNamed", { name: draft.label })}
          glyph="arrow-clockwise"
          text={uiText("chat.common.retry")}
          onClick={() => onRetry(draft.clientId)}
        />
      ) : null}
      <ChipButton
        label={uiText("chat.attachments.removeNamed", { name: draft.label })}
        glyph="x"
        onClick={() => onRemove(draft.clientId)}
      />
    </li>
  );
}

/** The draft chips as list items of the context strip (`<ul>`). */
export function Attachments({ mode, drafts, onRetry, onRemove }: AttachmentsProps): JSX.Element {
  return (
    <>
      {drafts.map((draft) => {
        const reference = draft.summary?.reference;
        return reference ? (
          <li
            key={draft.clientId}
            data-status={draft.status}
            style={{ display: "inline-flex", listStyle: "none" }}
          >
            <ReferenceChip
              mode={mode}
              reference={reference}
              onRemove={() => onRemove(draft.clientId)}
            />
          </li>
        ) : (
          <AttachmentChip
            key={draft.clientId}
            mode={mode}
            draft={draft}
            onRetry={onRetry}
            onRemove={onRemove}
          />
        );
      })}
    </>
  );
}
