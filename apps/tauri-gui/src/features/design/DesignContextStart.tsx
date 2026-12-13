/**
 * An open design's empty chat (Claude Design's "Start with context"): give
 * the design something real to stand on before the first message — the
 * project's design system, a Figma file, a screenshot for the composer, a
 * codebase or a GitHub repository as read-only project context. Each action
 * is an existing owner (the project's design fact, the library import, the
 * chat attachment picker, the project's read-only paths, the runtime's
 * design-source preparation); an action without one is left out.
 */

import { useState, type JSX } from "react";
import {
  isCurrentDesignSystem,
  type DesignSystemChoice,
  type DesignSystemView
} from "../../domain/design-catalog.js";
import { Button } from "../../ui/primitives/Button.js";
import { ContextMenu, type MenuEntry } from "../../ui/primitives/Menu.js";
import { IconTile } from "../../ui/primitives/ToolbarButton.js";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  type ThemePalette,
  tileSizes,
  iconSizes,
  roleStyle,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { TextField } from "../../ui/primitives/TextField.js";

export interface DesignContextActions {
  /** The project's design system (pack + imported); picking one switches the project to it. */
  systems?: {
    list: DesignSystemView[];
    design: DesignSystemChoice | undefined;
    /** Null clears the project's system. */
    onPick: (id: string | null) => void;
  };
  /** The chat's attachment picker (screenshots, images). */
  onScreenshot?: () => void;
  /** A folder as read-only project context (native picker grant). */
  onCodebase?: () => void;
  /** A Figma `.fig`: imported into the library, then the project's design system. */
  onFigma?: () => void;
  /** A repository or website (fetched by the runtime) as read-only context; resolves to the reason it failed. */
  onGitHub?: (url: string) => Promise<string | null>;
}

/** The project's system menu: every system (current checked), and None where a system can be cleared. */
export function designSystemMenuEntries(
  systems: DesignContextActions["systems"] | undefined
): MenuEntry[] {
  const entries: MenuEntry[] = (systems?.list ?? []).map((system) => ({
    kind: "item",
    id: system.id,
    label: system.title,
    icon: isCurrentDesignSystem(system, systems?.design) ? "check" : undefined,
    onSelect: () => systems?.onPick(system.id)
  }));
  // A pack system can be cleared; an imported one stays with its copied DESIGN.md.
  const hasSystem = !!systems?.design?.designSystem || !!systems?.design?.importedDesignSystem;
  if (systems && (!hasSystem || systems.design?.designSystem)) {
    entries.unshift({
      kind: "item",
      id: "none",
      label: uiText("design.common.none"),
      icon: hasSystem ? undefined : "check",
      onSelect: () => systems.onPick(null)
    });
  }
  return entries;
}

/** The inline "link a repository" row: a URL field and its Add button; Escape folds it. */
function RepositoryLinkForm(props: {
  mode: ThemeMode;
  repository: string;
  linking: boolean;
  onChange: (next: string | null) => void;
  onSubmit: () => void;
}): JSX.Element {
  const { mode, repository, linking, onChange, onSubmit } = props;
  return (
    <form
      aria-label={uiText("design.context.linkRepo")}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
      style={{ display: "flex", gap: 6 }}
    >
      <TextField
        mode={mode}
        fluid
        autoFocus
        aria-label={uiText("design.common.repositoryLink")}
        placeholder="https://github.com/owner/repo · https://example.com"
        value={repository}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") onChange(null);
        }}
        style={{ flex: 1 }}
      />
      <Button
        mode={mode}
        size="compact"
        variant="primary"
        type="submit"
        disabled={linking || !repository.trim()}
      >
        {linking ? uiText("design.context.fetching") : uiText("design.common.add")}
      </Button>
    </form>
  );
}

function ContextIntro({ palette }: { palette: ThemePalette }): JSX.Element {
  return (
    <div role="status" style={{ display: "grid", gap: 6, justifyItems: "center" }}>
      <span style={{ ...roleStyle("panelTitle"), color: palette.ink }}>
        {uiText("design.context.title")}
      </span>
      <span style={{ ...sizeStyle("caption"), color: palette.inkMuted, maxWidth: 240 }}>
        {uiText("design.context.text")}
      </span>
    </div>
  );
}

export function DesignContextStart(props: {
  mode: ThemeMode;
  actions: DesignContextActions;
}): JSX.Element {
  const { mode, actions } = props;
  const palette = paletteFor(mode);
  const [systemsAt, setSystemsAt] = useState<{ x: number; y: number } | null>(null);
  const [repository, setRepository] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const link = (): void => {
    const url = repository?.trim();
    if (!url || linking || !actions.onGitHub) return;
    setLinking(true);
    setLinkError(null);
    void actions
      .onGitHub(url)
      .then((reason) => {
        setLinkError(reason);
        if (!reason) setRepository(null);
      })
      .finally(() => setLinking(false));
  };
  const systems = actions.systems;
  const systemEntries = designSystemMenuEntries(systems);
  const rows: Array<{
    id: string;
    label: string;
    hint: string;
    glyph: string;
    run: (x: number, y: number) => void;
  }> = [
    ...(systems && systems.list.length > 0
      ? [
          {
            id: "system",
            label: uiText("design.common.designSystem"),
            hint: uiText("design.context.systemHint"),
            glyph: "palette",
            run: (x: number, y: number) => setSystemsAt({ x, y })
          }
        ]
      : []),
    ...(actions.onFigma
      ? [
          {
            id: "figma",
            label: uiText("design.context.figma"),
            hint: uiText("design.context.figmaHint"),
            glyph: "palette",
            run: () => actions.onFigma?.()
          }
        ]
      : []),
    ...(actions.onScreenshot
      ? [
          {
            id: "screenshot",
            label: uiText("design.context.screenshot"),
            hint: uiText("design.context.screenshotHint"),
            glyph: "image",
            run: () => actions.onScreenshot?.()
          }
        ]
      : []),
    ...(actions.onCodebase
      ? [
          {
            id: "codebase",
            label: uiText("design.context.codebase"),
            hint: uiText("design.context.codebaseHint"),
            glyph: "code",
            run: () => actions.onCodebase?.()
          }
        ]
      : []),
    ...(actions.onGitHub
      ? [
          {
            id: "github",
            label: uiText("design.context.linkRepo"),
            hint: uiText("design.context.githubHint"),
            glyph: "git-branch",
            run: () => setRepository((current) => current ?? "")
          }
        ]
      : [])
  ];
  return (
    <div
      className="cx-fade-in"
      style={{
        flex: 1,
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        padding: 24,
        textAlign: "center"
      }}
    >
      <ContextIntro palette={palette} />
      {rows.length > 0 ? (
        <div style={{ display: "grid", gap: 8, marginTop: 12, width: "100%", maxWidth: 240 }}>
          {rows.map((row) => (
            <button
              key={row.id}
              type="button"
              title={row.hint}
              className="cx-press"
              onClick={(event) => {
                const box = event.currentTarget.getBoundingClientRect();
                row.run(box.left, box.bottom + 4);
              }}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                height: 40,
                padding: "0 10px",
                borderRadius: radii.cluster,
                border: `1px solid ${withAlpha(palette.borderSoft, 0.85)}`,
                background: palette.panelBackground,
                color: palette.ink,
                ...sizeStyle("label", "medium"),
                textAlign: "start"
              }}
            >
              <IconTile
                mode={mode}
                glyph={row.glyph}
                size={tileSizes.sm}
                glyphSize={iconSizes.caption}
              />
              {row.label}
            </button>
          ))}
          {repository !== null ? (
            <RepositoryLinkForm
              mode={mode}
              repository={repository}
              linking={linking}
              onChange={setRepository}
              onSubmit={link}
            />
          ) : null}
          {linkError ? <InlineError mode={mode}>{linkError}</InlineError> : null}
        </div>
      ) : null}
      {systemsAt ? (
        <ContextMenu
          mode={mode}
          label={uiText("design.common.designSystem")}
          x={systemsAt.x}
          y={systemsAt.y}
          entries={systemEntries}
          onClose={() => setSystemsAt(null)}
        />
      ) : null}
    </div>
  );
}
