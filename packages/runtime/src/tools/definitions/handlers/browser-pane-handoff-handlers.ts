/**
 * The `browser` actions that move data across the page's border: answer a page
 * dialog, upload local files, list the files the pages downloaded, print the
 * page as a PDF. Files are vetted before the page sees them
 * (`vetUploadFiles`); the PDF lands in the workspace's bounded screenshot
 * directory beside screenshots, never in a folder the page names.
 */

import path from "node:path";
import type { BrowserPaneCall } from "../../browser-pane/browser-pane-call.js";
import type { BrowserPaneHost } from "../../browser-pane/browser-pane-host.js";
import { vetUploadFiles } from "../../browser-pane/browser-pane-upload-files.js";
import { saveToolPdf } from "../../browser-verify/verify-screenshots.js";
import { failure, respond, type BrowserPaneToolDeps } from "./browser-pane-handler-shared.js";

type HandoffCall = Extract<BrowserPaneCall, { action: "dialog" | "upload" | "downloads" | "pdf" }>;

async function printPage(host: BrowserPaneHost, deps: BrowserPaneToolDeps): Promise<string> {
  const { workspaceRoot } = deps;
  if (!workspaceRoot) return failure("pdf", "The PDF has no workspace to be saved in.");
  const bytes = await host.interactions.pageTools.pdf();
  const file = await saveToolPdf(workspaceRoot, bytes);
  const state = host.state();
  return JSON.stringify({
    success: true,
    action: "pdf",
    url: state?.url ?? "",
    title: state?.title ?? "",
    bytes: bytes.length,
    pdf_path: path.relative(workspaceRoot, file)
  });
}

export async function runHandoffAction(
  call: HandoffCall,
  host: BrowserPaneHost,
  deps: BrowserPaneToolDeps
): Promise<string> {
  const { action } = call;
  switch (call.action) {
    case "dialog": {
      if (call.accept === undefined) {
        return failure(action, "dialog needs value: accept or dismiss.");
      }
      return respond(action, await host.interactions.pageTools.dialog(call.accept, call.text));
    }
    case "upload": {
      const vetted = await vetUploadFiles(call.files ?? [], deps.resolveLocalFile);
      if (!vetted.ok) return failure(action, vetted.error);
      return respond(action, await host.interactions.pageTools.upload(call.target, vetted.files), {
        bytes: vetted.bytes
      });
    }
    case "downloads": {
      const state = host.state();
      const downloads = host.downloads.listForAgent();
      return JSON.stringify({
        success: true,
        action,
        url: state?.url ?? "",
        title: state?.title ?? "",
        count: downloads.length,
        downloads
      });
    }
    case "pdf":
      return printPage(host, deps);
  }
}
