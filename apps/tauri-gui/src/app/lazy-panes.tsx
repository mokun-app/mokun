/**
 * Companion panes loaded on first use: the browser pane, the Design preview
 * and the workspace editor (CodeMirror) are not part of the first paint, so
 * their code stays out of the startup bundle. The loading state is the shared
 * `EmptyState` the Canvas already uses.
 */

import type { ComponentProps, JSX } from "react";
import { useRef } from "react";
import { lazyPane } from "../ui/primitives/lazy-pane.js";

export const LazyBrowserPane = lazyPane(
  async () => (await import("../features/browser/BrowserPane.js")).BrowserPane
);
export const LazyDesignPreviewPane = lazyPane(
  async () => (await import("../features/design/DesignPreviewPane.js")).DesignPreviewPane
);
const LazyEditorChunk = lazyPane(
  async () => (await import("../features/editor/WorkspaceEditor.js")).WorkspaceEditor
);

/**
 * The editor mounts when it is first shown and stays mounted after (its tabs
 * live in it); until then it has nothing to hold.
 */
export function LazyWorkspaceEditor({
  active,
  ...props
}: ComponentProps<typeof LazyEditorChunk> & { active: boolean }): JSX.Element | null {
  const shown = useRef(false);
  if (active) shown.current = true;
  if (!shown.current) return null;
  return <LazyEditorChunk {...props} />;
}
