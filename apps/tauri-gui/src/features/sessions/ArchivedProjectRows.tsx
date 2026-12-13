/**
 * The archived chat projects on the Archive page (Swift `ArchivedProjectsSection`): hidden from the
 * lists, their automations paused, nothing deleted. Restore puts a project back; Delete asks what the
 * sidebar's Delete asks.
 */

import { useState, type JSX } from "react";
import type { ChatProjectSummary } from "../../application/session-store.js";
import { formatLocale } from "../../domain/ui-locale.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { Divider } from "../../ui/primitives/Divider.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { paletteFor, sizeStyle, tileSizes, type ThemeMode } from "../../ui/theme/tokens.js";
import { ProjectBadge } from "../projects/ProjectBadge.js";
import { ProjectDeleteDialog } from "../projects/ProjectDeleteDialog.js";

/** The archived projects and what the page can do with them. */
export interface ArchivedProjects {
  items: readonly ChatProjectSummary[];
  /** Resolves to the runtime's refusal, null on success. */
  onRestore: (project: ChatProjectSummary) => Promise<string | null>;
  onDelete: (project: ChatProjectSummary) => Promise<void>;
}

export function ArchivedProjectRows({
  mode,
  projects
}: {
  mode: ThemeMode;
  projects: ArchivedProjects;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [candidate, setCandidate] = useState<ChatProjectSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  return (
    <>
      <ul
        aria-label={uiText("chatTree.projects")}
        style={{ listStyle: "none", margin: 0, padding: 0 }}
      >
        {projects.items.map((project, index) => (
          <li key={project.id}>
            {index > 0 ? <Divider mode={mode} /> : null}
            <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0" }}>
              <ProjectBadge
                mode={mode}
                iconId={project.icon}
                colorId={project.color}
                size={tileSizes.md}
              />
              <span style={{ flex: 1, minWidth: 0, display: "grid", gap: 2 }}>
                <span
                  style={{
                    ...sizeStyle("body", "medium"),
                    color: palette.ink,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap"
                  }}
                >
                  {project.name}
                </span>
                {project.archivedAt ? (
                  <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
                    {uiText("projects.archived.archivedOn", {
                      date: new Date(project.archivedAt).toLocaleDateString(formatLocale, {
                        dateStyle: "medium"
                      })
                    })}
                  </span>
                ) : null}
              </span>
              <Button
                mode={mode}
                size="compact"
                disabled={busy}
                aria-label={`${uiText("projects.archived.restore")}: ${project.name}`}
                onClick={() => {
                  setBusy(true);
                  setFailure(null);
                  void projects
                    .onRestore(project)
                    .then((refusal) => setFailure(refusal))
                    .finally(() => setBusy(false));
                }}
              >
                {uiText("projects.archived.restore")}
              </Button>
              <Button
                mode={mode}
                size="compact"
                variant="danger"
                disabled={busy}
                aria-label={`${uiText("projects.archived.delete")} ${project.name}`}
                onClick={() => setCandidate(project)}
              >
                {uiText("projects.archived.delete")}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {failure ? <InlineError mode={mode}>{failure}</InlineError> : null}
      {candidate ? (
        <ProjectDeleteDialog
          mode={mode}
          name={candidate.name}
          busy={busy}
          onCancel={() => setCandidate(null)}
          onConfirm={() => {
            setBusy(true);
            void projects
              .onDelete(candidate)
              .catch((error: unknown) => setFailure(String(error)))
              .finally(() => {
                setBusy(false);
                setCandidate(null);
              });
          }}
        />
      ) : null}
    </>
  );
}
