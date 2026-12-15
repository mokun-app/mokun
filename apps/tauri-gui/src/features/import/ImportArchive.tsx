/** An export file, read: its projects, where the other chats go and whether Mokun learns from them. */

import type { JSX } from "react";
import { useState } from "react";
import type { ImportChatChoice, ImportPreview } from "../../domain/import-preview.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { StepHeading } from "../onboarding/StepHeading.js";
import { dataImportPath } from "../personalization/paths.js";
import type { ImportContext, ImportModelContext } from "./import-deps.js";
import { CheckRow, ImportCard, RadioGroupBlock, RadioRow } from "./ImportControls.js";
import { importAppName, monthYear } from "./import-labels.js";
import type { ArchiveChoice } from "./use-import-flow.js";

const CHAT_CHOICES = [
  ["sidebar", "importAssistants.archive.sidebar"],
  ["searchable", "importAssistants.archive.searchable"],
  ["none", "importAssistants.archive.leave"]
] as const satisfies ReadonlyArray<readonly [ImportChatChoice, string]>;

/** The file in one line: chats with their date range, projects, custom instructions. */
export function fileSummary(preview: ImportPreview): string {
  const { looseConversations: loose } = preview;
  const chats =
    loose.count + preview.projects.reduce((sum, project) => sum + project.conversationCount, 0);
  const parts: string[] = [];
  if (chats > 0) {
    parts.push(
      loose.earliest && loose.latest
        ? uiText("importAssistants.archive.chats", {
            count: chats,
            from: monthYear(loose.earliest),
            to: monthYear(loose.latest)
          })
        : uiText("importAssistants.archive.chatsUndated", { count: chats })
    );
  }
  if (preview.projects.length > 0) {
    parts.push(uiText("importAssistants.archive.projects", { count: preview.projects.length }));
  }
  if (preview.memories.length > 0) {
    parts.push(uiText("importAssistants.counts.memories", { count: preview.memories.length }));
  }
  if (preview.customInstructions) parts.push(uiText("importAssistants.archive.customInstructions"));
  return parts.join(" · ");
}

/** "Not included: 3 images · 1 file", or null when the whole export comes along. */
export function leftOutSummary({ leftOut, skipped }: ImportPreview): string | null {
  const { images, files, chats } = leftOut;
  const parts = [
    images > 0 ? uiText("importAssistants.archive.leftOutImages", { count: images }) : null,
    files > 0 ? uiText("importAssistants.archive.projectFiles", { count: files }) : null,
    chats > 0 ? uiText("importAssistants.archive.leftOutChats", { count: chats }) : null,
    skipped > 0 ? uiText("importAssistants.archive.unreadable", { count: skipped }) : null
  ].filter((part) => part !== null);
  if (parts.length === 0) return null;
  return uiText("importAssistants.archive.leftOut", { items: parts.join(" · ") });
}

/** What comes along in one project; "" for an empty one. */
function projectMeta({
  conversationCount: chats,
  hasInstructions,
  fileCount: files
}: ImportPreview["projects"][number]): string {
  return [
    chats > 0 ? uiText("importAssistants.archive.projectChats", { count: chats }) : null,
    hasInstructions ? uiText("importAssistants.archive.projectInstructions") : null,
    files > 0 ? uiText("importAssistants.archive.projectFiles", { count: files }) : null
  ]
    .filter((part) => part !== null)
    .join(" · ");
}

/** What the export does not say about its projects, so a gap is not taken for an import mistake. */
function projectsNote({ app, projects, projectChatsUnknown }: ImportPreview): string | undefined {
  const named = { app: importAppName(app) };
  if (projectChatsUnknown) return uiText("importAssistants.archive.projectChatsUnknown", named);
  return projects.some((project) => project.nameFromChat)
    ? uiText("importAssistants.archive.projectsUnnamed", named)
    : undefined;
}

function ArchiveProjects({
  mode,
  preview,
  projectIds,
  onToggle
}: {
  mode: ThemeMode;
  preview: ImportPreview;
  projectIds: ReadonlySet<string>;
  onToggle: (id: string) => void;
}): JSX.Element | null {
  if (preview.projects.length === 0) return null;
  const hint = projectsNote(preview);
  return (
    <ImportCard
      mode={mode}
      title={uiText("importAssistants.archive.projectsTitle")}
      {...(hint ? { hint } : {})}
    >
      {preview.projects.map((project) => (
        <CheckRow
          key={project.id}
          mode={mode}
          label={project.name}
          help={projectMeta(project)}
          checked={projectIds.has(project.id)}
          onChange={() => onToggle(project.id)}
        />
      ))}
    </ImportCard>
  );
}

/** Where the other chats go, and whether Mokun learns from them. */
function ArchiveQuestions({
  mode,
  app,
  loose,
  model,
  chats,
  learn,
  asksLearn,
  onChats,
  onLearn
}: {
  mode: ThemeMode;
  app: string;
  loose: number;
  model: ImportModelContext | null;
  chats: ImportChatChoice | null;
  learn: "yes" | "no" | null;
  asksLearn: boolean;
  onChats: (choice: ImportChatChoice) => void;
  onLearn: (choice: "yes" | "no") => void;
}): JSX.Element {
  const note = { ...sizeStyle("bodySmall"), color: paletteFor(mode).inkSecondary };
  return (
    <>
      {loose > 0 ? (
        <RadioGroupBlock
          mode={mode}
          question={uiText("importAssistants.archive.where", { count: loose })}
        >
          {CHAT_CHOICES.map(([choice, key]) => (
            <RadioRow
              key={choice}
              mode={mode}
              name="import-chats"
              label={uiText(key, { app })}
              checked={chats === choice}
              onChange={() => onChats(choice)}
            />
          ))}
        </RadioGroupBlock>
      ) : null}
      {asksLearn ? (
        <RadioGroupBlock
          mode={mode}
          question={uiText("importAssistants.archive.learn")}
          hint={uiText("importAssistants.archive.learnHint")}
        >
          {model ? (
            <RadioRow
              mode={mode}
              name="import-learn"
              label={
                model.local
                  ? uiText("importAssistants.archive.learnLocal", { model: model.model })
                  : uiText("importAssistants.archive.learnCloud", {
                      model: model.model,
                      provider: model.providerName
                    })
              }
              checked={learn === "yes"}
              onChange={() => onLearn("yes")}
            />
          ) : (
            <span style={note}>{uiText("importAssistants.archive.learnNeedsModel")}</span>
          )}
          <RadioRow
            mode={mode}
            name="import-learn"
            label={uiText("importAssistants.archive.learnNo")}
            checked={learn === "no"}
            onChange={() => onLearn("no")}
          />
        </RadioGroupBlock>
      ) : null}
    </>
  );
}

export function ImportArchive({
  mode,
  preview,
  context,
  busy,
  error,
  onBack,
  onAddFile,
  onContinue
}: {
  mode: ThemeMode;
  preview: ImportPreview;
  context: ImportContext | null;
  busy: boolean;
  error: string | null;
  onBack: () => void;
  /** Null without a native picker. */
  onAddFile: (() => void) | null;
  onContinue: (choice: ArchiveChoice, learningChats: number) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const app = importAppName(preview.app);
  const [projectIds, setProjectIds] = useState<ReadonlySet<string>>(
    () => new Set(preview.projects.map((project) => project.id))
  );
  const [chats, setChats] = useState<ImportChatChoice | null>(null);
  const [learn, setLearn] = useState<"yes" | "no" | null>(null);
  const loose = preview.looseConversations.count;
  const projectChats = preview.projects
    .filter((project) => projectIds.has(project.id))
    .reduce((sum, project) => sum + project.conversationCount, 0);
  const learnable = (chats === "none" ? 0 : loose) + projectChats;
  const model = context?.model ?? null;
  const asksChats = loose > 0;
  const asksLearn = learnable > 0;
  const hasWork =
    projectIds.size > 0 ||
    (asksChats && chats !== null && chats !== "none") ||
    preview.memories.length > 0;
  const ready = hasWork && (!asksChats || chats !== null) && (!asksLearn || learn !== null);
  const projectCount = projectIds.size;
  const leftOut = leftOutSummary(preview);
  const note = { ...sizeStyle("bodySmall"), color: palette.inkSecondary };

  const toggleProject = (id: string): void =>
    setProjectIds((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const submit = (): void => {
    onContinue(
      {
        chats: chats ?? "none",
        projectIds: [...projectIds],
        learn:
          learn === "yes" && model ? { provider: model.provider, model: model.model } : undefined
      },
      learn === "yes" ? learnable : 0
    );
  };

  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-start" }}>
        <Button mode={mode} variant="ghost" size="compact" onClick={onBack}>
          {uiText("importAssistants.back")}
        </Button>
        <StepHeading mode={mode} title={uiText("importAssistants.archive.title", { app })} />
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <span style={{ ...sizeStyle("body"), color: palette.ink }}>
            {fileSummary(preview) || uiText("importAssistants.archive.nothing")}
          </span>
          {leftOut ? <span style={note}>{leftOut}</span> : null}
        </div>
        {onAddFile ? (
          <Button
            mode={mode}
            variant="secondary"
            size="compact"
            disabled={busy}
            onClick={onAddFile}
          >
            {uiText("importAssistants.archive.addFile")}
          </Button>
        ) : null}
      </div>
      <ArchiveProjects
        mode={mode}
        preview={preview}
        projectIds={projectIds}
        onToggle={toggleProject}
      />
      {preview.customInstructions ? (
        <ImportCard mode={mode} title={uiText("importAssistants.archive.instructionsTitle")}>
          <span style={{ ...sizeStyle("body"), color: palette.ink }}>
            {preview.customInstructions}
          </span>
          <span style={note}>
            {uiText("importAssistants.archive.instructionsText", {
              field: uiText("importAssistants.review.instructions")
            })}
          </span>
        </ImportCard>
      ) : null}
      <ArchiveQuestions
        mode={mode}
        app={app}
        loose={loose}
        model={model}
        chats={chats}
        learn={learn}
        asksLearn={asksLearn}
        onChats={setChats}
        onLearn={setLearn}
      />
      <ImportCard mode={mode} title={uiText("importAssistants.archive.waitTitle")}>
        <span style={note}>
          {uiText("importAssistants.archive.waitText", { where: dataImportPath() })}
        </span>
      </ImportCard>
      {error ? (
        <InlineError mode={mode} size="body">
          {error}
        </InlineError>
      ) : null}
      <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
        <span style={{ flex: 1, ...sizeStyle("bodySmall"), color: palette.inkMuted }}>
          {uiText("importAssistants.archive.footnote")}
        </span>
        <Button mode={mode} variant="primary" disabled={busy || !ready} onClick={submit}>
          {busy
            ? uiText("importAssistants.archive.importing")
            : projectCount > 0
              ? uiText("importAssistants.archive.importProjects", { count: projectCount })
              : uiText("importAssistants.archive.importChats")}
        </Button>
      </div>
    </>
  );
}
