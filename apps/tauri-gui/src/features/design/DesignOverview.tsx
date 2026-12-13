/**
 * The Design tab's start page (laid
 * out like Claude Design): "What should we create?", the composer card
 * (brief, files, design system, model, send), "Choose a template" — one tile
 * per output type the runtime serves — and the library tabs below (projects
 * with their covers, design systems, templates). Everything it lists comes
 * from the runtime (`getDesignPack`, project records, `getDesignProjectCover`);
 * this view owns only the unsent choices.
 */

import { useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from "react";
import type { DesignCatalogPreviewLoader } from "../../app/use-design-catalog-previews.js";
import type { ChatProjectSummary } from "../../application/session-store.js";
import type { DesignFolderView } from "../../domain/design-folder.js";
import type { DesignImportNotes } from "../../domain/design-import-notes.js";
import type {
  DesignCoverView,
  DesignOutputType,
  DesignPackView,
  DesignSystemPreviewView
} from "../../domain/design-catalog.js";
import { paletteFor, typeScale, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import {
  DesignOverviewHeader,
  DesignSystemRemoveDialog,
  StartFolderChip,
  useBriefFileDrop,
  useBriefInbox,
  importAction,
  useSystemRemoval,
  knownSystemId,
  useSystemPreview
} from "./design-overview-parts.js";
import { DesignBlueprintGrid } from "./DesignBlueprintGrid.js";
import { DesignChosenSystem } from "./DesignChosenSystem.js";
import { DesignComposerCard } from "./DesignComposerCard.js";
import { ModelTriggerLayoutProvider } from "../chat/composer-profile.js";
import { DesignLibrary } from "./DesignLibrary.js";
import { DesignSystemPicker } from "./DesignSystemPicker.js";
import { DesignTemplateGallery } from "./DesignTemplateGallery.js";
import { uiText } from "../../i18n/ui-text.js";
import { windowAxisColumnStyle } from "../../ui/primitives/window-axis.js";

export { matchingDesignProjects } from "./design-project-search.js";

export interface NewDesignInput {
  brief: string;
  outputType: DesignOutputType;
  template?: string;
  /** A pack or an imported system; the runtime copies either into the project. */
  designSystem?: string;
  /** Files picked for the brief (native grants; the runtime keeps them for the brief). */
  files?: BriefFile[];
  /** The project's name; absent = the brief's first line. */
  name?: string;
  /** The design folder (UI: "Project") to create it in; absent = a loose design. */
  folderId?: string;
}

/** A file picked for the brief: the grant Rust resolves, and its name. */
export interface BriefFile {
  grantId: string;
  name: string;
}

export interface DesignOverviewProps {
  mode: ThemeMode;
  pack: DesignPackView;
  projects: ChatProjectSummary[];
  /** By project id: a cover, null without one, absent while it loads. */
  covers: Readonly<Record<string, DesignCoverView | null>>;
  /** Template and system pictures (runtime); absent shows icons and swatches. */
  catalogPreview?: DesignCatalogPreviewLoader;
  /** Star or unstar a design (its `pinned`). */
  onToggleStar?: (project: ChatProjectSummary) => void;
  creating: boolean;
  error: string | null;
  /** Resolves to the new project's id, null when it was not created (the reason is `error`). */
  onCreate: (input: NewDesignInput) => Promise<string | null>;
  onOpen: (projectId: string) => void;
  /** The composer's model picker (the chat's own, `main` role); absent hides the chip. */
  modelPicker?: ReactNode;
  /** Native picker for files to send with the brief. */
  onPickBriefFiles?: () => Promise<BriefFile[]>;
  /** The chosen design system's preview (runtime `getDesignSystemPreview`). */
  loadSystemPreview?: (id: string) => Promise<DesignSystemPreviewView | null>;
  /** A design's actions menu (right click, or its "…" button) at viewport coordinates. */
  onProjectMenu?: (project: ChatProjectSummary, x: number, y: number) => void;
  /**
   * Pick and import a design system (folder, or a .zip / Markdown file) into
   * the runtime's library; resolves to the new system's id, null when
   * cancelled or refused (the reason arrives as `error`).
   */
  onImportDesignSystem?: (directory: boolean) => Promise<string | null>;
  /** Remove an imported system from the library. */
  onRemoveDesignSystem?: (id: string) => void;
  /** Rename an imported system; false when the runtime refused. */
  onRenameDesignSystem?: (id: string, title: string) => Promise<boolean>;
  importing?: boolean;
  /** What the last import could not carry over, shown beside the system; absent = nothing to tell. */
  importNotes?: DesignImportNotes | null;
  onDismissImportNotes?: () => void;
  /** The folder "New design here" preselected: a removable chip, sent as `folderId`. */
  folder?: Pick<DesignFolderView, "id" | "name"> | null;
  onClearFolder?: () => void;
  /** Bumps when the sidebar asks for a new design: the brief takes focus. */
  focusRequest?: number;
  /** A draft waiting for the brief (a hand-over from another surface), and its consumer. */
  briefSeed?: { text: string; nonce: number } | null;
  onBriefSeedTaken?: () => void;
  /** "Set up design system" (the guided form); absent where the catalog has no such type. */
  onSetUpDesignSystem?: () => void;
}

const BRIEF_PLACEHOLDER = uiText("design.overview.briefPlaceholder");

/** The start page's model picker reads as a captioned field, like the design-system one. */
function startModelPicker(picker: ReactNode): ReactNode {
  return picker ? (
    <ModelTriggerLayoutProvider layout="field">{picker}</ModelTriggerLayoutProvider>
  ) : null;
}

function NoPackNote(props: { mode: ThemeMode }): JSX.Element {
  return (
    <span style={{ ...sizeStyle("caption"), color: paletteFor(props.mode).inkMuted }}>
      {uiText("design.overview.noPack")}
    </span>
  );
}

export function DesignOverview(props: DesignOverviewProps): JSX.Element {
  const { mode, pack } = props;
  const [brief, setBrief] = useState("");
  const [outputType, setOutputType] = useState<DesignOutputType | null>(null);
  const [template, setTemplate] = useState<string | null>(null);
  const [designSystem, setDesignSystem] = useState<string | null>(null);
  const [briefFiles, setBriefFiles] = useState<BriefFile[]>([]);
  const pageRef = useRef<HTMLDivElement | null>(null);
  useBriefInbox(pageRef, props, setBrief);
  const systemPreview = useSystemPreview(designSystem, props.loadSystemPreview);
  // A system the library no longer has (removed elsewhere) is no choice.
  const chosenSystem = knownSystemId(pack, designSystem);
  const importDesignSystem = importAction(props, setDesignSystem);
  // Removing a library system asks first; the dialog is this page's, whichever list asked.
  const removal = useSystemRemoval(props.onRemoveDesignSystem, designSystem, setDesignSystem);
  const removingSystem = pack.designSystems.find((system) => system.id === removal.asking) ?? null;
  // The user's pick, else the catalog's default (C1) — never silently "first".
  const selectedType =
    (outputType && pack.outputTypes.some((type) => type.id === outputType) ? outputType : null) ??
    pack.defaultOutputType ??
    null;
  const templates = useMemo(
    () => pack.templates.filter((entry) => entry.outputType === selectedType),
    [pack.templates, selectedType]
  );
  // A template belongs to one output type: switching types drops a template of another.
  useEffect(() => {
    setTemplate((current) =>
      current && templates.some((entry) => entry.id === current) ? current : null
    );
  }, [templates]);
  const canCreate = brief.trim().length > 0 && selectedType !== null && !props.creating;
  const canAttach = props.onPickBriefFiles !== undefined && !props.creating;
  const briefDrop = useBriefFileDrop(canAttach, setBriefFiles);
  const create = (): void => {
    if (!canCreate || !selectedType) return;
    briefDrop.clearNotice();
    const sent = briefFiles;
    // A design that was not created keeps its files: their grants are still unused.
    void props
      .onCreate({
        brief: brief.trim(),
        outputType: selectedType,
        ...(template ? { template } : {}),
        ...(chosenSystem ? { designSystem: chosenSystem } : {}),
        ...(props.folder ? { folderId: props.folder.id } : {}),
        ...(sent.length > 0 ? { files: sent } : {})
      })
      .then((id) => {
        if (id) setBriefFiles((files) => files.filter((file) => !sent.includes(file)));
      })
      .catch(() => undefined);
  };

  return (
    <div
      ref={pageRef}
      style={{
        flex: 1,
        minHeight: 0,
        overflow: "auto",
        padding: "40px 28px 48px",
        position: "relative"
      }}
    >
      <DesignBlueprintGrid mode={mode} />
      <div
        style={{
          ...windowAxisColumnStyle(typeScale.composerMaxWidth),
          display: "grid",
          gap: 20
        }}
      >
        <DesignOverviewHeader mode={mode} />
        <DesignComposerCard
          mode={mode}
          brief={brief}
          onBrief={setBrief}
          placeholder={BRIEF_PLACEHOLDER}
          files={briefFiles}
          onRemoveFile={(grantId) =>
            setBriefFiles((files) => files.filter((entry) => entry.grantId !== grantId))
          }
          onPickFiles={
            props.onPickBriefFiles
              ? () => {
                  void props
                    .onPickBriefFiles?.()
                    .then((picked) => setBriefFiles((files) => [...files, ...picked]))
                    .catch(() => undefined);
                }
              : undefined
          }
          system={
            <DesignSystemPicker
              mode={mode}
              systems={pack.designSystems}
              selected={chosenSystem}
              onSelect={setDesignSystem}
              onImport={importDesignSystem}
              onRemove={removal.ask}
              onRename={props.onRenameDesignSystem}
              importing={props.importing === true}
              onSetUp={props.onSetUpDesignSystem}
            />
          }
          scope={
            props.folder && props.onClearFolder ? (
              <StartFolderChip mode={mode} folder={props.folder} onClear={props.onClearFolder} />
            ) : null
          }
          model={startModelPicker(props.modelPicker)}
          canCreate={canCreate}
          creating={props.creating}
          onCreate={create}
          error={props.error ?? briefDrop.notice}
          {...(briefDrop.drop ? { drop: briefDrop.drop } : {})}
        />
        <DesignChosenSystem
          mode={mode}
          preview={systemPreview?.system.id === chosenSystem ? systemPreview : null}
          loader={props.catalogPreview}
          notes={props.importNotes}
          onDismissNotes={props.onDismissImportNotes}
        />
        <DesignTemplateGallery
          mode={mode}
          outputTypes={pack.outputTypes}
          selectedType={selectedType}
          onSelectType={setOutputType}
          templates={templates}
          template={template}
          onSelectTemplate={setTemplate}
          loader={props.catalogPreview}
          system={chosenSystem}
        />
        {removingSystem ? (
          <DesignSystemRemoveDialog
            mode={mode}
            system={removingSystem}
            onCancel={removal.cancel}
            onConfirm={removal.confirm}
          />
        ) : null}
        {pack.available ? null : <NoPackNote mode={mode} />}
        <div style={{ height: 14 }} />
        <DesignLibrary
          mode={mode}
          pack={pack}
          projects={props.projects}
          covers={props.covers}
          loader={props.catalogPreview}
          onOpen={props.onOpen}
          onProjectMenu={props.onProjectMenu}
          onToggleStar={props.onToggleStar}
          designSystem={chosenSystem}
          onSelectSystem={(id) => {
            setDesignSystem(id);
            if (id) pageRef.current?.scrollTo?.({ top: 0, behavior: "smooth" });
          }}
          onImport={importDesignSystem}
          onSetUpSystem={props.onSetUpDesignSystem}
          onRemoveSystem={removal.ask}
          onRenameSystem={props.onRenameDesignSystem}
          importing={props.importing === true}
          onUseTemplate={(type, id) => {
            setOutputType(type);
            setTemplate(id);
            // The pick lands in the composer: bring it into view.
            pageRef.current?.scrollTo?.({ top: 0, behavior: "smooth" });
          }}
        />
      </div>
    </div>
  );
}
