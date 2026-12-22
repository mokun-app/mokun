/**
 * The workspace editor, one per project root. Leaving a project whose editor has unsaved
 * edits parks it (hidden, no disk access) instead of unmounting it, so its tabs, buffers and
 * undo history are there when the person comes back (Swift `WorkspaceEditorStore.setActiveWorkspace`).
 * A clean editor goes with its project. Unsaved files also register with the shell's leave
 * guard, which is what a quit or window close asks about.
 */

import { basename } from "../domain/workspace-path.js";
import type { ComponentProps, JSX } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LeaveGuard } from "../application/leave-guard.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import { LazyWorkspaceEditor } from "./lazy-panes.js";
import { trimTrailing } from "../domain/char-trim.js";

type EditorProps = ComponentProps<typeof LazyWorkspaceEditor>;

export interface EditorHostProps {
  /** The current project root; its editor is the one shown. */
  root: string | null;
  /** Props of the shown editor. */
  shown: EditorProps;
  /** Props every parked editor keeps (theme, file port, platform). */
  parked: Pick<EditorProps, "mode" | "fileIO" | "platform">;
  leaveGuard: LeaveGuard;
  /** Chat projects: name the unsaved files; a root no project serves is named by its folder. Never ends a parked editor. */
  projects?: readonly Pick<ChatProjectSummary, "name" | "workspaceRoot">[];
}

/** The project serving `root` (the folder itself or a folder inside it), the deepest one. */
function projectOf(
  root: string,
  projects: readonly Pick<ChatProjectSummary, "name" | "workspaceRoot">[]
): Pick<ChatProjectSummary, "name" | "workspaceRoot"> | null {
  let best: Pick<ChatProjectSummary, "name" | "workspaceRoot"> | null = null;
  for (const project of projects) {
    const base = project.workspaceRoot && trimTrailing(project.workspaceRoot, "/");
    if (!base || (root !== base && !root.startsWith(`${base}/`))) continue;
    if (!best || base.length > (best.workspaceRoot?.length ?? 0)) best = project;
  }
  return best;
}

export function EditorHost({
  root,
  shown,
  parked,
  leaveGuard,
  projects
}: EditorHostProps): JSX.Element {
  const [unsaved, setUnsaved] = useState<ReadonlyMap<string, readonly string[]>>(new Map());
  const unsavedRef = useRef(unsaved);
  unsavedRef.current = unsaved;
  const report = useCallback((rootKey: string, paths: readonly string[]) => {
    setUnsaved((prev) => {
      if ((prev.get(rootKey)?.length ?? 0) === 0 && paths.length === 0) return prev;
      const next = new Map(prev);
      if (paths.length === 0) next.delete(rootKey);
      else next.set(rootKey, paths);
      return next;
    });
  }, []);

  const projectsRef = useRef(projects);
  projectsRef.current = projects;
  const names = useCallback(
    () =>
      [...unsavedRef.current].flatMap(([rootKey, paths]) => {
        const project = projectOf(rootKey, projectsRef.current ?? []);
        return paths.map((path) => `${project?.name ?? basename(rootKey)} › ${basename(path)}`);
      }),
    []
  );
  const dirty = useCallback(() => unsavedRef.current.size > 0, []);
  useEffect(
    () => leaveGuard.register(dirty, { scope: "workspace-editor", unsavedNames: names }),
    [leaveGuard, dirty, names]
  );
  useEffect(() => leaveGuard.changed(), [leaveGuard, unsaved]);

  const current = root ?? "";
  const roots = useMemo(() => [...new Set([current, ...unsaved.keys()])], [current, unsaved]);
  return (
    <>
      {roots.map((rootKey) => (
        <div
          key={rootKey}
          data-editor-root={rootKey}
          style={{ display: rootKey === current ? "contents" : "none" }}
        >
          <RootEditor
            rootKey={rootKey}
            parked={rootKey !== current}
            report={report}
            props={
              rootKey === current ? shown : { ...parked, active: false, workspaceRoot: rootKey }
            }
          />
        </div>
      ))}
    </>
  );
}

function RootEditor({
  rootKey,
  parked,
  report,
  props
}: {
  rootKey: string;
  parked: boolean;
  report: (rootKey: string, paths: readonly string[]) => void;
  props: EditorProps;
}): JSX.Element {
  const onUnsavedChange = useCallback(
    (paths: readonly string[]) => report(rootKey, paths),
    [report, rootKey]
  );
  return <LazyWorkspaceEditor {...props} parked={parked} onUnsavedChange={onUnsavedChange} />;
}
