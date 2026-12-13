/** The review: what Mokun would keep, as a profile and a list of memories to untick or edit. */

import type { JSX } from "react";
import { useState } from "react";
import type {
  ImportMemory,
  ImportCommitParams,
  ImportPreview,
  ImportProfile
} from "../../domain/import-preview.js";
import { defaultKept } from "../../domain/import-preview.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { StepHeading } from "../onboarding/StepHeading.js";
import type { ImportContext } from "./import-deps.js";
import { CheckRow, ImportCard } from "./ImportControls.js";
import { ImportMemoryRow } from "./ImportMemoryRow.js";
import { ImportProfileCard } from "./ImportProfileCard.js";
import { buildCommit, keptMemories, type StyleKey } from "./import-selection.js";
import type { ArchiveChoice } from "./use-import-flow.js";

export interface ReviewKeep {
  params: ImportCommitParams;
  /** Whether a profile or style goes with it. */
  profile: boolean;
  more: boolean;
}

function keepLabel(memories: number, profile: boolean): string {
  if (memories === 0)
    return uiText(profile ? "importAssistants.review.keepProfile" : "importAssistants.review.keep");
  return uiText(
    profile
      ? "importAssistants.review.keepProfileAndMemories"
      : "importAssistants.review.keepMemories",
    { count: memories }
  );
}

function ReviewMemories({
  mode,
  memories,
  kept,
  edits,
  count,
  onKeep,
  onEdit
}: {
  mode: ThemeMode;
  memories: readonly ImportMemory[];
  kept: ReadonlySet<string>;
  edits: Readonly<Record<string, string>>;
  count: number;
  onKeep: (id: string, on: boolean) => void;
  onEdit: (id: string, text: string) => void;
}): JSX.Element {
  return (
    <ImportCard
      mode={mode}
      title={uiText("importAssistants.review.memories")}
      hint={uiText("importAssistants.review.kept", { kept: count, total: memories.length })}
    >
      {memories.length === 0 ? (
        <span style={{ ...sizeStyle("body"), color: paletteFor(mode).inkSecondary }}>
          {uiText("importAssistants.review.none")}
        </span>
      ) : (
        <ul style={{ margin: 0, padding: 0 }}>
          {memories.map((memory) => (
            <ImportMemoryRow
              key={memory.id}
              mode={mode}
              memory={memory}
              kept={kept.has(memory.id)}
              text={edits[memory.id] ?? memory.text}
              onKeep={(on) => onKeep(memory.id, on)}
              onEdit={(text) => onEdit(memory.id, text)}
            />
          ))}
        </ul>
      )}
    </ImportCard>
  );
}

export function ImportReview({
  mode,
  preview,
  archive,
  context,
  busy,
  error,
  onBack,
  onKeep
}: {
  mode: ThemeMode;
  preview: ImportPreview;
  archive: ArchiveChoice | null;
  context: ImportContext | null;
  busy: boolean;
  error: string | null;
  onBack: () => void;
  onKeep: (keep: ReviewKeep) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [profile, setProfile] = useState<ImportProfile>(preview.profile);
  const [removedStyle, setRemovedStyle] = useState<ReadonlySet<StyleKey>>(new Set());
  const [kept, setKept] = useState<ReadonlySet<string>>(() => defaultKept(preview.memories));
  const [edits, setEdits] = useState<Readonly<Record<string, string>>>({});
  const [projectIds, setProjectIds] = useState<ReadonlySet<string>>(
    () => new Set(preview.projects.map((project) => project.id))
  );
  const [remember, setRemember] = useState(true);
  const asksRemember = context !== null && !context.chatSpaceMemory;

  const choices = (): Parameters<typeof buildCommit>[1] => ({
    profile,
    removedStyle,
    kept,
    edits,
    projectIds: archive ? archive.projectIds : [...projectIds],
    chats: archive?.chats ?? "none",
    rememberGeneralChats: asksRemember ? remember : null,
    learn: archive?.learn
  });
  const params = buildCommit(preview, choices());
  const count = keptMemories(preview.memories, kept, edits).length;
  const hasProfile = params.profile !== undefined || params.style !== undefined;
  const nothing = !hasProfile && count === 0 && params.projectIds.length === 0;
  const keep = (more: boolean): void => onKeep({ params, profile: hasProfile, more });

  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-start" }}>
        <Button mode={mode} variant="ghost" size="compact" onClick={onBack}>
          {uiText("importAssistants.back")}
        </Button>
        <StepHeading
          mode={mode}
          title={uiText("importAssistants.review.title")}
          subtitle={uiText("importAssistants.review.subtitle")}
        />
      </div>
      {preview.sorted ? null : (
        <span style={{ ...sizeStyle("bodySmall"), color: palette.warning }}>
          {uiText("importAssistants.review.unsorted")}
        </span>
      )}
      <div style={{ display: "flex", gap: 16, alignItems: "flex-start", flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 320px", minWidth: 0 }}>
          <ImportProfileCard
            mode={mode}
            profile={profile}
            style={preview.style}
            removedStyle={removedStyle}
            projects={preview.projects}
            projectIds={projectIds}
            showProjects={archive === null}
            onProfile={(patch) => setProfile((current) => ({ ...current, ...patch }))}
            onRemoveStyle={(key) => setRemovedStyle((current) => new Set([...current, key]))}
            onProject={(id, on) =>
              setProjectIds((current) => {
                const next = new Set(current);
                if (on) next.add(id);
                else next.delete(id);
                return next;
              })
            }
          />
        </div>
        <div style={{ flex: "1.4 1 380px", minWidth: 0 }}>
          <ReviewMemories
            mode={mode}
            memories={preview.memories}
            kept={kept}
            edits={edits}
            count={count}
            onKeep={(id, on) =>
              setKept((current) => {
                const next = new Set(current);
                if (on) next.add(id);
                else next.delete(id);
                return next;
              })
            }
            onEdit={(id, text) => setEdits((current) => ({ ...current, [id]: text }))}
          />
        </div>
      </div>
      {error ? (
        <InlineError mode={mode} size="body">
          {error}
        </InlineError>
      ) : null}
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        {asksRemember ? (
          <CheckRow
            mode={mode}
            label={uiText("importAssistants.review.remember")}
            checked={remember}
            onChange={() => setRemember((value) => !value)}
          />
        ) : null}
        <span style={{ flex: 1 }} />
        <Button
          mode={mode}
          variant="secondary"
          disabled={busy || nothing}
          onClick={() => keep(true)}
        >
          {uiText("importAssistants.review.more")}
        </Button>
        <Button
          mode={mode}
          variant="primary"
          disabled={busy || nothing}
          onClick={() => keep(false)}
        >
          {busy ? uiText("importAssistants.review.keeping") : keepLabel(count, hasProfile)}
        </Button>
      </div>
    </>
  );
}
