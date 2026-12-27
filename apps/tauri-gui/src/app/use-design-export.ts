/**
 * Exporting a page (the artifact route's `?export=`, saved through the native
 * dialog): the export in flight with its remark, and the confirmation or
 * failure line it leaves. One hook for every surface that exports a page —
 * the Design preview bar and the chat Canvas — so the wording, the recording
 * progress line and the rule that a result belongs to the page it started on
 * (`design-action-target.ts`) are written once.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  exportNoteLine,
  isVideoExport,
  videoExportLine,
  type DesignExportArtifact,
  type DesignExportFormat,
  type DesignExportRun
} from "../domain/design-export.js";
import type { DesignDevice } from "../domain/design-zoom.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import { uiText } from "../i18n/ui-text.js";
import type { ActionLines } from "./design-action-target.js";

/** A previewed page and the chat whose folder holds it. */
export interface DesignExportTarget {
  sessionId: string;
  ref: string;
}

export interface DesignExportInput {
  connectionId: string | null;
  /** Native export; resolves to where the file was saved, null when cancelled. */
  exportArtifact: DesignExportArtifact;
  /** The preview's device view: a recording is filmed in it. */
  device?: DesignDevice | undefined;
  /** The page the lines belong to: a result shows only while it is the shown one. */
  lines: ActionLines;
}

export interface DesignExport {
  /** The export on its way (a recording shows its progress line from it). */
  exporting: DesignExportRun | null;
  /** `duration` (s) only for a recording; absent lets the runtime pick the page's length. */
  exportPage: (page: DesignExportTarget, format: DesignExportFormat, duration?: number) => void;
  /** Stop the export in flight (a recording can take minutes). */
  cancelExport: () => void;
}

/** "Saved the … as “name”." per export format (one sentence each: word order differs). */
function savedNotice(format: DesignExportFormat, name: string): string {
  switch (format) {
    case "pdf":
      return uiText("app.design.saved.pdf", { name });
    case "png":
      return uiText("app.design.saved.image", { name });
    case "html":
      return uiText("app.design.saved.html", { name });
    case "zip":
      return uiText("app.design.saved.zip", { name });
    case "pptx":
    case "pptx_image":
      return uiText("app.design.saved.pptx", { name });
    case "gif":
      return uiText("app.design.saved.gif", { name });
    case "wav":
      return uiText("app.design.saved.sound", { name });
    default:
      return uiText("app.design.saved.video", { name });
  }
}

/** The file name of a saved path (either separator). */
function savedName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

export function useDesignExport(input: DesignExportInput): DesignExport {
  const { connectionId, exportArtifact, device, lines } = input;
  const { begin: beginAction } = lines;
  const setError = lines.error.set;
  const setNotice = lines.notice.set;
  const [exporting, setExporting] = useState<DesignExportRun | null>(null);
  const exportRun = useRef<AbortController | null>(null);

  const exportPage = useCallback(
    (page: DesignExportTarget, format: DesignExportFormat, duration?: number): void => {
      if (!connectionId || !page.sessionId || exporting) return;
      const guard = beginAction();
      setError(null, guard);
      setNotice(null, guard);
      setExporting({ format, startedAt: Date.now(), ...(duration ? { duration } : {}) });
      const run = new AbortController();
      exportRun.current = run;
      let remark: string | null = null;
      void exportArtifact(connectionId, page.sessionId, page.ref, format, {
        ...(duration ? { duration } : {}),
        ...(isVideoExport(format) && device ? { device } : {}),
        signal: run.signal,
        onNote: (note) => {
          remark = exportNoteLine(note);
        }
      })
        .then((saved) => {
          if (saved) {
            setNotice(
              [savedNotice(format, savedName(saved)), remark].filter(Boolean).join(" "),
              guard
            );
          }
        })
        .catch((cause: unknown) => setError(unknownErrorMessage(cause), guard))
        .finally(() => {
          exportRun.current = null;
          setExporting(null);
        });
    },
    [connectionId, exporting, exportArtifact, device, beginAction, setError, setNotice]
  );

  return { exporting, exportPage, cancelExport: () => exportRun.current?.abort() };
}

/** The recording's progress line, ticking each second while one runs; null otherwise. */
export function useVideoExportLine(run: DesignExportRun | null): string | null {
  const [now, setNow] = useState(() => Date.now());
  const recording = run !== null && isVideoExport(run.format);
  useEffect(() => {
    if (!recording) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [recording]);
  return run && recording ? videoExportLine(run, now) : null;
}
