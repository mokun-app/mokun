/**
 * "Set up your design system" (laid out like Claude Design): in
 * place of the start page, a name and blurb, then optional examples — GitHub
 * links, code folders on this computer, Figma `.fig` files, PowerPoint templates, fonts / logos /
 * assets — and notes. "Continue to generation" hands it all to the runtime,
 * which reads only what it needs; state and rules live in
 * `app/use-design-setup.ts` and the runtime. This only lays it out.
 */

import { useEffect, useRef, type JSX, type ReactNode } from "react";
import type { DesignSetup, DesignSourceKind } from "../../app/use-design-setup.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  weights,
  iconSizes,
  roleStyle,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { DesignBlueprintGrid } from "./DesignBlueprintGrid.js";
import { DesignSetupLinkRow, DesignSetupSourceRow, SetupChips } from "./DesignSetupRows.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { TextArea, TextField } from "../../ui/primitives/TextField.js";

/** The continue button's text: reading a website takes longer than reading files. */
function continueLabel(setup: DesignSetup): string {
  if (!setup.preparing) return uiText("design.setup.continue");
  return setup.form.websiteUrls.length > 0
    ? uiText("design.setup.readingWebsites")
    : uiText("design.setup.reading");
}

export function DesignSystemSetup(props: {
  mode: ThemeMode;
  setup: DesignSetup;
  /** Sources from this computer need the desktop app's picker. */
  canPickFiles: boolean;
}): JSX.Element {
  const { mode, setup } = props;
  const palette = paletteFor(mode);
  const muted = { fontWeight: weights.regular, color: palette.inkMuted } as const;
  // Keys land on the page itself: Escape leaves, Cmd/Ctrl+Return continues (Mac parity).
  const rootRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => rootRef.current?.focus({ preventScroll: true }), []);
  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.defaultPrevented || event.nativeEvent.isComposing) return;
        if (event.key === "Escape") {
          event.preventDefault();
          setup.close();
        } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          void setup.continueToGeneration();
        }
      }}
      style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          padding: "12px 16px",
          borderBottom: `1px solid ${withAlpha(palette.borderSoft, 0.7)}`
        }}
      >
        <Button
          mode={mode}
          size="compact"
          variant="secondary"
          disabled={setup.preparing}
          onClick={setup.close}
        >
          <PhosphorGlyph id="caret-left" size={iconSizes.caption} />
          {uiText("design.setup.back")}
        </Button>
        <Button
          mode={mode}
          size="compact"
          variant="primary"
          disabled={!setup.canContinue}
          onClick={() => void setup.continueToGeneration()}
        >
          {continueLabel(setup)}
          {setup.preparing ? null : <PhosphorGlyph id="arrow-right" size={iconSizes.caption} />}
        </Button>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflow: "auto", position: "relative" }}>
        <DesignBlueprintGrid mode={mode} />
        <form
          aria-label={uiText("design.setup.title")}
          onSubmit={(event) => {
            event.preventDefault();
            void setup.continueToGeneration();
          }}
          style={{
            position: "relative",
            maxWidth: 600,
            margin: "0 auto",
            padding: "40px 16px 48px"
          }}
        >
          <fieldset
            disabled={setup.preparing}
            style={{
              border: 0,
              margin: 0,
              padding: 0,
              minWidth: 0,
              display: "grid",
              gap: 20
            }}
          >
            <header
              style={{ display: "grid", gap: 6, justifyItems: "center", textAlign: "center" }}
            >
              <h1 style={{ margin: 0, ...roleStyle("pageTitle"), color: palette.ink }}>
                {uiText("design.setup.title")}
              </h1>
              <p style={{ margin: 0, ...sizeStyle("body"), color: palette.inkMuted }}>
                {uiText("design.setup.subtitle")}
              </p>
            </header>

            <SetupField mode={mode} label={uiText("design.setup.nameLabel")}>
              <TextField
                mode={mode}
                fluid
                value={setup.form.name}
                placeholder={uiText("design.setup.namePlaceholder")}
                onChange={(event) => setup.setForm({ name: event.target.value })}
              />
            </SetupField>
            <SetupField
              mode={mode}
              label={
                <>
                  {uiText("design.setup.whatLabel")}{" "}
                  <span style={muted}>{uiText("design.setup.optional")}</span>
                </>
              }
            >
              <TextArea
                mode={mode}
                fluid
                value={setup.form.blurb}
                rows={3}
                placeholder={uiText("design.setup.blurbPlaceholder")}
                onChange={(event) => setup.setForm({ blurb: event.target.value })}
              />
            </SetupField>

            <SetupExamplesHeading mode={mode} />

            <SetupSourcesCard mode={mode} setup={setup} canPickFiles={props.canPickFiles} />
            <SetupField mode={mode} label={uiText("design.setup.notesLabel")}>
              <TextArea
                mode={mode}
                fluid
                value={setup.form.notes}
                rows={3}
                placeholder={uiText("design.setup.notesPlaceholder")}
                onChange={(event) => setup.setForm({ notes: event.target.value })}
              />
            </SetupField>
            {setup.error ? <InlineError mode={mode}>{setup.error}</InlineError> : null}
          </fieldset>
        </form>
      </div>
    </div>
  );
}

/** The optional examples: GitHub links, code folders, Figma files, PowerPoint templates and assets, with their chips. */
/** The "examples" title over the sources card, with its optional note and hint. */
function SetupExamplesHeading({ mode }: { mode: ThemeMode }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div style={{ display: "grid", gap: 4 }}>
      <h2 style={{ margin: 0, ...roleStyle("panelTitle"), color: palette.ink }}>
        {uiText("design.setup.examplesTitle")}{" "}
        <span style={{ fontWeight: weights.regular, color: palette.inkMuted }}>
          {uiText("design.setup.allOptional")}
        </span>
      </h2>
      <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
        {uiText("design.setup.examplesHint")}
      </span>
    </div>
  );
}

/** A labelled setup field: the bold label (with an optional muted note) over its input. */
function SetupField(props: {
  mode: ThemeMode;
  label: ReactNode;
  children: ReactNode;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <label style={{ display: "grid", gap: 6 }}>
      <span style={{ ...sizeStyle("label", "semibold"), color: palette.ink }}>{props.label}</span>
      {props.children}
    </label>
  );
}

function SetupSourcesCard(props: {
  mode: ThemeMode;
  setup: DesignSetup;
  canPickFiles: boolean;
}): JSX.Element {
  const { mode, setup } = props;
  const palette = paletteFor(mode);
  const rowProps = { mode, setup, canPickFiles: props.canPickFiles };
  return (
    <div
      style={{
        display: "grid",
        borderRadius: radii.cluster,
        border: `1px solid ${withAlpha(palette.borderSoft, 0.85)}`,
        background: palette.panelBackground
      }}
    >
      <DesignSetupLinkRow
        mode={mode}
        title={uiText("design.setup.githubTitle")}
        fieldLabel={uiText("design.common.repositoryLink")}
        placeholder="https://github.com/owner/repo"
        draft={setup.repositoryDraft}
        onDraft={setup.setRepositoryDraft}
        onAdd={() => setup.addRepository()}
        glyph="git-branch"
        links={setup.form.githubUrls}
        onRemove={setup.removeRepository}
      />
      <DesignSetupLinkRow
        mode={mode}
        title={uiText("design.setup.websiteTitle")}
        note={uiText("design.setup.websiteNote")}
        fieldLabel={uiText("design.setup.websiteTitle")}
        placeholder="https://example.com"
        draft={setup.websiteDraft}
        onDraft={setup.setWebsiteDraft}
        onAdd={() => setup.addWebsite()}
        glyph="browser"
        links={setup.form.websiteUrls}
        onRemove={setup.removeWebsite}
      />
      <SetupPickRow
        {...rowProps}
        kind="folder"
        title={uiText("design.setup.computerTitle")}
        note={uiText("design.setup.computerNote")}
        browseLabel={uiText("design.setup.chooseFolder")}
        glyph="folder"
      />
      <SetupPickRow
        {...rowProps}
        kind="fig"
        title={uiText("design.setup.figTitle")}
        note={uiText("design.setup.figNote")}
        browseLabel={uiText("design.setup.chooseFig")}
        glyph="palette"
      />
      <SetupPickRow
        {...rowProps}
        kind="office"
        title={uiText("design.setup.officeTitle")}
        note={uiText("design.setup.officeNote")}
        browseLabel={uiText("design.setup.chooseOffice")}
        glyph="stack"
      />
      <SetupPickRow
        {...rowProps}
        kind="asset"
        title={uiText("design.setup.assetsTitle")}
        browseLabel={uiText("design.setup.chooseFile")}
        glyph="image"
        last
      />
    </div>
  );
}

/** One native-picker row of the examples (a folder, a `.fig`, a PowerPoint template, assets) with its chips. */
function SetupPickRow(props: {
  mode: ThemeMode;
  setup: DesignSetup;
  canPickFiles: boolean;
  kind: DesignSourceKind;
  title: string;
  note?: string;
  browseLabel: string;
  glyph: string;
  last?: boolean;
}): JSX.Element {
  const { mode, setup, kind } = props;
  return (
    <DesignSetupSourceRow
      mode={mode}
      title={props.title}
      {...(props.note ? { note: props.note } : {})}
      {...(props.last ? { last: true } : {})}
      needsDesktop={!props.canPickFiles}
      {...(props.canPickFiles
        ? { browse: { label: props.browseLabel, onClick: () => setup.pick(kind) } }
        : {})}
    >
      <SetupChips
        mode={mode}
        glyph={props.glyph}
        items={setup.sources
          .filter((source) => source.kind === kind)
          .map((source) => ({ id: source.grantId, label: source.name }))}
        onRemove={setup.removeSource}
      />
    </DesignSetupSourceRow>
  );
}
