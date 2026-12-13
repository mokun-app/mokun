/** Memories by prompt: copy one prompt, ask the old assistant, paste its answer back. */

import type { JSX } from "react";
import { useState } from "react";
import type { ImportApp } from "../../domain/import-preview.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { TextArea } from "../../ui/primitives/TextField.js";
import { useTransientFlag } from "../../ui/primitives/use-transient-flag.js";
import { fontStacks, paletteFor, radii, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { StepHeading } from "../onboarding/StepHeading.js";
import { ImportCard } from "./ImportControls.js";
import { importAppName } from "./import-labels.js";

const ASSISTANTS = [
  { app: "chatgpt", url: "https://chatgpt.com" },
  { app: "claude", url: "https://claude.ai" },
  { app: "gemini", url: "https://gemini.google.com" },
  { app: "copilot", url: "https://copilot.microsoft.com" }
] as const satisfies ReadonlyArray<{ app: ImportApp; url: string }>;

/** Lines of the pasted answer, as the count line shows them. */
export function pastedLineCount(text: string): number {
  return text.split(/\r?\n/).filter((line) => line.trim() !== "").length;
}

export function ImportPaste({
  mode,
  busy,
  error,
  hasModel,
  onBack,
  onOpen,
  onSort
}: {
  mode: ThemeMode;
  busy: boolean;
  error: string | null;
  hasModel: boolean;
  onBack: () => void;
  onOpen: (url: string) => void;
  onSort: (text: string, app: ImportApp | undefined) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [text, setText] = useState("");
  const [opened, setOpened] = useState<ImportApp | undefined>(undefined);
  const [copied, flashCopied] = useTransientFlag();
  const lines = pastedLineCount(text);
  const prompt = uiText("importAssistants.paste.prompt");
  const note = { ...sizeStyle("bodySmall"), color: palette.inkSecondary };
  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-start" }}>
        <Button mode={mode} variant="ghost" size="compact" onClick={onBack}>
          {uiText("importAssistants.back")}
        </Button>
        <StepHeading mode={mode} title={uiText("importAssistants.paste.title")} />
      </div>
      <ImportCard mode={mode} title={uiText("importAssistants.paste.step1")}>
        <pre
          style={{
            margin: 0,
            padding: 12,
            whiteSpace: "pre-wrap",
            ...sizeStyle("bodySmall"),
            fontFamily: fontStacks.mono,
            lineHeight: 1.5,
            color: palette.ink,
            background: palette.panelMuted,
            borderRadius: radii.control
          }}
        >
          {prompt}
        </pre>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <Button
            mode={mode}
            variant="secondary"
            size="compact"
            onClick={() => {
              void navigator.clipboard?.writeText(prompt);
              flashCopied();
            }}
          >
            {uiText(copied ? "importAssistants.paste.copied" : "importAssistants.paste.copy")}
          </Button>
          <span style={note}>{uiText("importAssistants.paste.remove")}</span>
        </div>
      </ImportCard>
      <ImportCard mode={mode} title={uiText("importAssistants.paste.step2")}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {ASSISTANTS.map((entry) => (
            <Button
              key={entry.app}
              mode={mode}
              variant="secondary"
              size="compact"
              onClick={() => {
                setOpened(entry.app);
                onOpen(entry.url);
              }}
            >
              {uiText("importAssistants.paste.open", { app: importAppName(entry.app) })}
            </Button>
          ))}
        </div>
        <span style={note}>{uiText("importAssistants.paste.openNote")}</span>
        <span style={note}>{uiText("importAssistants.paste.incomplete")}</span>
      </ImportCard>
      <ImportCard mode={mode} title={uiText("importAssistants.paste.step3")}>
        <TextArea
          mode={mode}
          fluid
          mono
          rows={8}
          value={text}
          aria-label={uiText("importAssistants.paste.answerLabel")}
          onChange={(event) => setText(event.target.value)}
        />
        {error ? <InlineError mode={mode}>{error}</InlineError> : null}
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <Button
            mode={mode}
            variant="primary"
            disabled={busy || lines === 0}
            onClick={() => onSort(text, opened)}
          >
            {uiText(busy ? "importAssistants.paste.sorting" : "importAssistants.paste.sort")}
          </Button>
          <span style={note}>
            {lines > 0 ? uiText("importAssistants.paste.lines", { count: lines }) : ""}
          </span>
        </div>
        {hasModel ? null : <span style={note}>{uiText("importAssistants.paste.noModel")}</span>}
      </ImportCard>
    </>
  );
}
