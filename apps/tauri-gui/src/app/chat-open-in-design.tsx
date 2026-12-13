/**
 * "Open in Design" for the Canvas's pinned page: the dialog's target for a page
 * whose kind has the tool (`openInDesign` of `pageKinds`, named by the runtime),
 * with no run count or age in the way. A chat's page the runtime flags
 * (`ArtifactEntry.canOpenInDesign`, rule `isDesignSeedablePage`; a PowerPoint
 * file, kind `office.file`, included) goes through `openInDesign`; a page or
 * PowerPoint file of the code workspace (a code mockup included) through
 * `openRepoInDesign`'s `seedPage`.
 */

import type { CanvasOpenInDesign } from "../features/chat/ChatCanvasPane.js";
import type { OpenInDesignPort } from "../features/chat/OpenInDesignPanel.js";
import { basename, relativeUnder } from "../domain/workspace-path.js";
import { pageHas, type PageKind } from "../ui/actions/ui-page-kinds.js";

export function canvasOpenInDesign(input: {
  sessionId: string | null;
  /** The pinned file's ref in the chat, or its absolute path in the code workspace; null: nothing is pinned. */
  path: string | null;
  /** What the runtime says the page is; null until it did. */
  kind: PageKind | null;
  workspaceRoot: string | null;
  /** The chat's file listing offers this page for Open in Design (`ArtifactEntry.canOpenInDesign`). */
  canOpen: boolean;
  port: OpenInDesignPort;
}): CanvasOpenInDesign | undefined {
  const { sessionId, path, kind, port } = input;
  if (!path || !pageHas(kind, "openInDesign")) return undefined;
  if (input.canOpen && sessionId && (kind === "chat.page" || kind === "office.file")) {
    return { port, target: { sessionId, ref: path, pageName: basename(path) } };
  }
  if (kind === "chat.page") return undefined;
  const seedPage = input.workspaceRoot ? relativeUnder(input.workspaceRoot, path) : null;
  return seedPage
    ? { port, target: { workspace: true, seedPage, pageName: basename(seedPage) } }
    : undefined;
}
