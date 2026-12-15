/** The chooser: memories by prompt, or chats and projects from an export. */

import type { JSX } from "react";
import { Badge } from "../../ui/primitives/Badge.js";
import { Button } from "../../ui/primitives/Button.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { paletteFor, radii, sizeStyle, withAlpha, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { dataImportPath } from "../personalization/paths.js";
import { StepHeading } from "../onboarding/StepHeading.js";

/** The assistants' own help articles on exporting; without a language in the address they open in the reader's. */
export const EXPORT_GUIDES = {
  ChatGPT: "https://help.openai.com/articles/7260999",
  Claude: "https://support.claude.com/articles/9450526"
} as const;

const GRID = [
  { name: "ChatGPT", text: "chatgpt" },
  { name: "Claude", text: "claude" },
  { name: "Gemini", text: "gemini" },
  { name: "Copilot", text: "copilot" },
  { name: "Open WebUI", text: "openWebui" },
  { name: "LibreChat", text: "libreChat" },
  { name: "LM Studio", text: "lmStudio" },
  { name: "Claude Code · Cursor", text: "codingTools" }
] as const;

function Card({
  mode,
  kind,
  children
}: {
  mode: ThemeMode;
  kind: "memories" | "chats";
  children: JSX.Element;
}): JSX.Element {
  const palette = paletteFor(mode);
  const copy = `importAssistants.chooser.${kind}` as const;
  return (
    <section
      aria-label={uiText(`${copy}.title`)}
      style={{
        flex: "1 1 0",
        minWidth: 0,
        display: "flex",
        flexDirection: "column",
        gap: 10,
        padding: 20,
        borderRadius: radii.card,
        background: palette.panelBackground,
        boxShadow: `inset 0 0 0 1px ${withAlpha(palette.borderSoft, 0.9)}`
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <h2 style={{ margin: 0, ...sizeStyle("sectionTitle", "semibold"), color: palette.ink }}>
          {uiText(`${copy}.title`)}
        </h2>
        <Badge mode={mode}>{uiText(`${copy}.badge`)}</Badge>
      </div>
      <p style={{ margin: 0, ...sizeStyle("body"), lineHeight: 1.5, color: palette.inkSecondary }}>
        {uiText(`${copy}.text`)}
      </p>
      <span style={{ ...sizeStyle("bodySmall"), color: palette.inkMuted }}>
        {uiText(`${copy}.sources`)}
      </span>
      <div style={{ display: "flex", gap: 8, marginTop: "auto", paddingTop: 6 }}>{children}</div>
    </section>
  );
}

function ExportGuideLink({
  mode,
  app,
  onOpenUrl
}: {
  mode: ThemeMode;
  app: keyof typeof EXPORT_GUIDES;
  onOpenUrl: (url: string) => void;
}): JSX.Element {
  const label = uiText("importAssistants.chooser.exportGuide");
  return (
    <div style={{ marginLeft: -8 }}>
      <Button
        mode={mode}
        variant="ghost"
        size="compact"
        aria-label={`${app}: ${label}`}
        onClick={() => onOpenUrl(EXPORT_GUIDES[app])}
      >
        {label} ↗
      </Button>
    </div>
  );
}

export function ImportChooser({
  mode,
  busy,
  error,
  canPick,
  onPaste,
  onPick,
  onOpenUrl
}: {
  mode: ThemeMode;
  busy: boolean;
  error: string | null;
  /** The native picker exists (desktop app). */
  canPick: boolean;
  onPaste: () => void;
  onPick: (kind: "files" | "folder") => void;
  onOpenUrl: (url: string) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <>
      <StepHeading
        mode={mode}
        title={uiText("importAssistants.chooser.title")}
        subtitle={uiText("importAssistants.chooser.subtitle")}
      />
      {error ? (
        <InlineError mode={mode} size="body">
          {error}
        </InlineError>
      ) : null}
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
        <Card mode={mode} kind="memories">
          <Button mode={mode} variant="primary" disabled={busy} onClick={onPaste}>
            {uiText("importAssistants.chooser.memories.action")}
          </Button>
        </Card>
        <Card mode={mode} kind="chats">
          <>
            <Button
              mode={mode}
              variant="secondary"
              disabled={busy || !canPick}
              onClick={() => onPick("files")}
            >
              {uiText("importAssistants.chooser.chats.action")}
            </Button>
            <Button
              mode={mode}
              variant="ghost"
              disabled={busy || !canPick}
              onClick={() => onPick("folder")}
            >
              {uiText("importAssistants.chooser.chats.folder")}
            </Button>
          </>
        </Card>
      </div>
      {canPick ? null : (
        <span style={{ ...sizeStyle("bodySmall"), color: palette.inkMuted }}>
          {uiText("importAssistants.chooser.noPicker")}
        </span>
      )}
      <p style={{ margin: 0, ...sizeStyle("bodySmall"), color: palette.inkMuted }}>
        {uiText("importAssistants.chooser.footnote", { where: dataImportPath() })}
      </p>
      <section
        aria-label={uiText("importAssistants.chooser.gridTitle")}
        style={{ display: "flex", flexDirection: "column", gap: 8 }}
      >
        <h3
          style={{ margin: 0, ...sizeStyle("bodySmall", "semibold"), color: palette.inkSecondary }}
        >
          {uiText("importAssistants.chooser.gridTitle")}
        </h3>
        <dl
          style={{
            margin: 0,
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))",
            gap: "8px 24px"
          }}
        >
          {GRID.map((row) => (
            <div key={row.name} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <dt style={{ ...sizeStyle("body", "semibold"), color: palette.ink }}>{row.name}</dt>
              <dd style={{ margin: 0, ...sizeStyle("bodySmall"), color: palette.inkSecondary }}>
                {uiText(`importAssistants.chooser.grid.${row.text}`)}
                {row.name in EXPORT_GUIDES ? (
                  <ExportGuideLink
                    mode={mode}
                    app={row.name as keyof typeof EXPORT_GUIDES}
                    onOpenUrl={onOpenUrl}
                  />
                ) : null}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}
