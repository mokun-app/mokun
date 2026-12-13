/**
 * What the browser pane draws over the page: the certificate warning of a
 * refused navigation (it covers the page), else the page's own prompt, else
 * the error view of a crashed tab or failed navigation; the downloads card
 * sits on top of any of them.
 */

import type { JSX } from "react";
import type { BrowserPagePrompt } from "../../domain/browser-page-prompt.js";
import type { BrowserPaneView, FittedImage } from "../../domain/browser-pane.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import type { BrowserNavigateParams, BrowserPanePort } from "./browser-pane-port.js";
import { BrowserDownloadsPanel } from "./BrowserDownloadsPanel.js";
import { BrowserErrorView } from "./BrowserErrorView.js";
import { BrowserCertificateWarning } from "./BrowserCertificateWarning.js";
import { BrowserPromptOverlay, type BrowserPromptAnswer } from "./BrowserPromptOverlay.js";
import { useBrowserTaskRestart } from "./use-browser-task-restart.js";

export interface BrowserPageOverlayProps {
  mode: ThemeMode;
  pane: BrowserPaneView | null;
  /** The prompt still to answer (answered ones are filtered out by the pane). */
  prompt: BrowserPagePrompt | null;
  geometry: { fitted: FittedImage; viewport: { width: number; height: number } };
  onNavigate: (params: BrowserNavigateParams) => void;
  onAnswerPrompt: (id: string, answer: BrowserPromptAnswer) => void;
  onChooseFiles: (id: string, multiple: boolean) => void;
  onImportSignIns: () => void;
  port: Pick<BrowserPanePort, "openExternally" | "restartTask">;
  downloadsOpen: boolean;
  onOpenDownload: (path: string, reveal: boolean) => void;
}

export function BrowserPageOverlay({
  mode,
  pane,
  prompt,
  geometry,
  onNavigate,
  onAnswerPrompt,
  onChooseFiles,
  onImportSignIns,
  port,
  downloadsOpen,
  onOpenDownload
}: BrowserPageOverlayProps): JSX.Element | null {
  const downloads = downloadsOpen ? (
    <BrowserDownloadsPanel mode={mode} downloads={pane?.downloads ?? []} onOpen={onOpenDownload} />
  ) : null;
  const taskRestart = useBrowserTaskRestart(port, pane?.loadError != null, () =>
    onNavigate({ action: "reload" })
  );
  const crashed = pane?.tabs.some((tab) => tab.active && tab.crashed) === true;
  if (pane?.certificate) {
    return (
      <>
        <BrowserCertificateWarning
          mode={mode}
          warning={pane.certificate}
          onBack={() => onNavigate({ action: "dismissWarning" })}
          onProceed={() => onNavigate({ action: "proceedUnsafe" })}
        />
        {downloads}
      </>
    );
  }
  if (!prompt && (crashed || pane?.loadError)) {
    return (
      <>
        <BrowserErrorView
          mode={mode}
          loadError={crashed ? null : (pane?.loadError ?? null)}
          onRetry={() => onNavigate({ action: "reload" })}
          taskRestart={taskRestart}
        />
        {downloads}
      </>
    );
  }
  if (!prompt) return downloads;
  return (
    <>
      <BrowserPromptOverlay
        key={prompt.id}
        mode={mode}
        prompt={prompt}
        fitted={geometry.fitted}
        viewport={geometry.viewport}
        canImportSignIns={pane?.cookieImport != null}
        onAnswer={(answer) => onAnswerPrompt(prompt.id, answer)}
        onChooseFiles={() => onChooseFiles(prompt.id, prompt.kind === "file" && prompt.multiple)}
        onImportSignIns={onImportSignIns}
        onOpenExternally={
          pane && /^https?:/.test(pane.url) ? () => port.openExternally(pane.url) : undefined
        }
      />
      {downloads}
    </>
  );
}
