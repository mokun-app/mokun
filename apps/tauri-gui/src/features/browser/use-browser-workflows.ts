/**
 * Saved browser workflows of the pane: the list, the recording state and the
 * menu entries. The runtime owns record / replay (`browserPaneWorkflows`,
 * `browserPaneRunWorkflow`, `browserPaneRecord`); this only drives them.
 */

import { useEffect, useRef, useState, type RefObject } from "react";
import type { BrowserWorkflowSummaryView } from "../../domain/browser-pane.js";
import type { MenuEntry } from "../../ui/primitives/Menu.js";
import { uiText } from "../../i18n/ui-text.js";
import type { BrowserPanePort } from "./browser-pane-port.js";

export interface BrowserWorkflowsState {
  /** Name of the running recording, null when none is. */
  recordingName: string | null;
  menuAt: { x: number; y: number } | null;
  anchorRef: RefObject<HTMLSpanElement | null>;
  entries: MenuEntry[];
  recordDialog: boolean;
  toggleMenu: () => void;
  closeMenu: () => void;
  startRecording: (name: string) => void;
  closeRecordDialog: () => void;
}

export function useBrowserWorkflows(
  port: BrowserPanePort,
  visible: boolean,
  sessionId: string | null,
  setError: (reason: string | null) => void
): BrowserWorkflowsState {
  const [workflows, setWorkflows] = useState<BrowserWorkflowSummaryView[]>([]);
  const [recordingName, setRecordingName] = useState<string | null>(null);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const [recordDialog, setRecordDialog] = useState(false);
  const anchorRef = useRef<HTMLSpanElement | null>(null);

  // Saved workflows refresh while the pane is on screen (a new chat starts empty).
  useEffect(() => {
    if (!visible) return;
    let alive = true;
    void port.listWorkflows().then((list) => {
      if (alive) setWorkflows(list);
    });
    return () => {
      alive = false;
    };
  }, [port, visible, sessionId]);
  useEffect(() => setRecordingName(null), [sessionId]);

  const runWorkflow = (name: string): void => {
    setError(null);
    void port.runWorkflow(name).then((reply) => {
      if (!reply.ok) setError(reply.reason);
    });
  };
  const startRecording = (name: string): void => {
    setError(null);
    void port.recordWorkflow("start", name).then((reply) => {
      if (reply.ok) setRecordingName(name);
      else setError(reply.reason);
    });
  };
  const stopRecording = (): void => {
    setError(null);
    void port.recordWorkflow("stop").then((reply) => {
      if (reply.ok) {
        setRecordingName(null);
        void port.listWorkflows().then(setWorkflows);
      } else {
        setError(reply.reason);
      }
    });
  };
  const entries: MenuEntry[] = [
    recordingName
      ? {
          kind: "item",
          id: "stop-recording",
          label: uiText("browser.pane.stopRecording", { name: recordingName }),
          icon: "stop-circle",
          onSelect: stopRecording
        }
      : {
          kind: "item",
          id: "record-workflow",
          label: uiText("browser.pane.record"),
          icon: "circle",
          onSelect: () => setRecordDialog(true)
        },
    { kind: "separator", id: "workflows-separator" },
    ...(workflows.length === 0
      ? ([
          {
            kind: "item",
            id: "no-workflows",
            label: uiText("browser.pane.noWorkflows"),
            disabled: true,
            onSelect: () => {}
          }
        ] satisfies MenuEntry[])
      : workflows.map((workflow): MenuEntry => {
          return {
            kind: "item",
            id: `run-${workflow.name}`,
            label: workflow.name,
            icon: "play",
            onSelect: () => runWorkflow(workflow.name)
          };
        }))
  ];
  const toggleMenu = (): void => {
    const rect = anchorRef.current?.getBoundingClientRect();
    if (menuAt === null) void port.listWorkflows().then(setWorkflows);
    setMenuAt(menuAt ? null : { x: rect?.left ?? 0, y: (rect?.bottom ?? 0) + 4 });
  };

  return {
    recordingName,
    menuAt,
    anchorRef,
    entries,
    recordDialog,
    toggleMenu,
    closeMenu: () => setMenuAt(null),
    startRecording,
    closeRecordDialog: () => setRecordDialog(false)
  };
}
