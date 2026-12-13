/**
 * Inline email card for a `draft_email` row (runtime
 * `agent/presentation/email-draft.ts`): To / Cc / Bcc / Subject / body are
 * editable in place (the body reads as markdown until focused), "Open in
 * Mail" hands the runtime's `mailto:` URL to the OS. It replaces the tool
 * step like the side-task chip does. State and saving live in
 * `use-email-draft.ts`; this file is layout (GUI-Design-Rules P5, P6, S1, S6,
 * C1, C5, V1, V2).
 */

import { useEffect, useId, useState, type JSX } from "react";
import type { EmailDraftFormField, EmailDraftView } from "../../domain/email-draft.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { Divider } from "../../ui/primitives/Divider.js";
import { IconTile } from "../../ui/primitives/ToolbarButton.js";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  weights,
  tileSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { EmailDraftBody } from "./EmailDraftBody.js";
import { useEmailDraftEditor, type EmailDraftActions } from "./use-email-draft.js";

export type { EmailDraftActions } from "./use-email-draft.js";

/** How long "Copy" reads "Copied" (ms). */
const copiedLabelMs = 1500;

export interface EmailDraftCardProps {
  mode: ThemeMode;
  messageId: string;
  draft: EmailDraftView;
  actions?: EmailDraftActions | undefined;
}

const fieldReset = {
  flex: 1,
  minWidth: 0,
  padding: 0,
  border: "none",
  background: "transparent",
  fontFamily: "inherit",
  ...sizeStyle("body")
} as const;

function FieldRow({
  mode,
  label,
  value,
  placeholder,
  strong,
  onChange
}: {
  mode: ThemeMode;
  label: string;
  value: string;
  placeholder?: string;
  strong?: boolean;
  onChange: (value: string) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const id = useId();
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 12px" }}>
      <label
        htmlFor={id}
        style={{ width: 56, flexShrink: 0, ...sizeStyle("bodySmall"), color: palette.inkMuted }}
      >
        {label}
      </label>
      <input
        id={id}
        type="text"
        value={value}
        placeholder={placeholder}
        spellCheck={strong === true}
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
        style={{
          ...fieldReset,
          color: palette.ink,
          ...(strong ? { fontWeight: weights.semibold } : {})
        }}
      />
    </div>
  );
}

export function EmailDraftCard({
  mode,
  messageId,
  draft,
  actions
}: EmailDraftCardProps): JSX.Element {
  const palette = paletteFor(mode);
  const editor = useEmailDraftEditor({ messageId, draft, update: actions?.update });
  const { form, setField } = editor;
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const addRecipients = uiText("chat.emailDraft.addRecipients");

  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(false), copiedLabelMs);
    return () => clearTimeout(timer);
  }, [copied]);

  const field = (name: EmailDraftFormField) => (value: string) => setField(name, value);

  const copyBody = (): void => {
    void navigator.clipboard
      ?.writeText(form.body)
      .then(() => setCopied(true))
      .catch(() => undefined);
  };

  const openInMail = (): void => {
    if (!actions) return;
    setOpening(true);
    setOpenError(null);
    void editor
      .flush()
      .then(async (saved) => {
        if (!saved.ok) return;
        if (!saved.mailtoUrl) {
          setOpenError(uiText("chat.emailDraft.openFailed"));
          return;
        }
        try {
          await actions.openMail(saved.mailtoUrl);
        } catch (error) {
          setOpenError(unknownErrorMessage(error, uiText("chat.emailDraft.openFailed")));
        }
      })
      .finally(() => setOpening(false));
  };

  const error = openError ?? editor.saveError;

  return (
    <div
      data-email-draft=""
      style={{
        margin: "8px 0",
        borderRadius: radii.card,
        background: withAlpha(palette.panelBackground, 0.92),
        border: `1px solid ${withAlpha(palette.borderSoft, 0.85)}`,
        overflow: "hidden"
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px" }}>
        <IconTile mode={mode} glyph="envelope" size={tileSizes.md} />
        <span style={{ flex: 1, ...sizeStyle("body", "semibold"), color: palette.ink }}>
          {uiText("chat.emailDraft.title")}
        </span>
        <Button mode={mode} size="compact" variant="secondary" onClick={copyBody}>
          {copied ? uiText("chat.emailDraft.copied") : uiText("chat.emailDraft.copy")}
        </Button>
        <Button
          mode={mode}
          size="compact"
          variant="primary"
          disabled={!actions || opening}
          onClick={openInMail}
        >
          {uiText("chat.emailDraft.openInMail")}
        </Button>
      </div>
      <Divider mode={mode} />
      <FieldRow
        mode={mode}
        label={uiText("chat.emailDraft.to")}
        value={form.to}
        placeholder={addRecipients}
        onChange={field("to")}
      />
      <Divider mode={mode} />
      <FieldRow
        mode={mode}
        label={uiText("chat.emailDraft.cc")}
        value={form.cc}
        placeholder={addRecipients}
        onChange={field("cc")}
      />
      <Divider mode={mode} />
      <FieldRow
        mode={mode}
        label={uiText("chat.emailDraft.bcc")}
        value={form.bcc}
        placeholder={addRecipients}
        onChange={field("bcc")}
      />
      <Divider mode={mode} />
      <FieldRow
        mode={mode}
        label={uiText("chat.emailDraft.subject")}
        value={form.subject}
        strong
        onChange={field("subject")}
      />
      <Divider mode={mode} />
      <div style={{ padding: "10px 12px" }}>
        <EmailDraftBody
          mode={mode}
          value={form.body}
          label={uiText("chat.emailDraft.body")}
          placeholder={uiText("chat.emailDraft.bodyPlaceholder")}
          color={palette.ink}
          onChange={field("body")}
        />
      </div>
      {error ? (
        <div
          role="alert"
          style={{ padding: "0 12px 10px", ...sizeStyle("caption"), color: palette.danger }}
        >
          {error}
        </div>
      ) : null}
    </div>
  );
}
