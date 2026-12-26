/**
 * `sendArtifactComments` — the comment pins of a Design page sent as one chat
 * message: the user's own words, with one reference chip per pin naming its
 * element (`chat/artifact-comments-send.ts`). The pins are marked sent once
 * the message went out.
 */

import { pathToFileURL } from "node:url";

import {
  artifactCommentsPath,
  parseArtifactCommentPinIds,
  readArtifactComments,
  readPageSource,
  updateArtifactComments,
  type ArtifactCommentsFile
} from "../../chat/artifact-comments.js";
import { artifactCommentsSend } from "../../chat/artifact-comments-send.js";
import { designFailure } from "../../design/design-error.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { designPageFile } from "./chat-files-design-actions.js";
import { admitSendOnce } from "./generation-send.js";
import { sendOutcome, type RequestOutcome } from "./design-send-outcome.js";

/** Stamp `ids` sent on the current revision; one more try when another client wrote in between. */
function markSent(pageAbs: string, ids: string[]): ArtifactCommentsFile {
  const ops = [{ op: "mark_sent" as const, ids }];
  let file = readArtifactComments(pageAbs);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const updated = updateArtifactComments(pageAbs, file.revision, ops);
    if (updated.ok) return updated.file;
    file = updated.file;
  }
  return file;
}

/** Admit the pins' chips (ids go to `admitted`), send the user's words, mark the pins sent. */
export async function sendArtifactComments(
  deps: IpcServerDeps,
  args: Record<string, unknown>,
  signal: AbortSignal | undefined,
  admitted: string[]
): Promise<RequestOutcome> {
  const sessionId = typeof args.sessionId === "string" ? args.sessionId.trim() : "";
  const requested = typeof args.path === "string" ? args.path : "";
  if (!sessionId || !/\.html?$/i.test(requested)) return designFailure("invalid_params");
  const page = designPageFile(deps, sessionId, requested);
  if ("success" in page) return { ...page };
  const send = artifactCommentsSend(
    page,
    readArtifactComments(page.abs),
    parseArtifactCommentPinIds(args.pinIds),
    {
      // A code session's mockup is edited with the workspace tools only.
      surface: page.area === "workspace" ? "code-viewer" : "design-preview",
      pageHtml: readPageSource(page.abs),
      windowTokens: deps.store.getState().maxContextTokens
    }
  );
  if (!send) return designFailure("nothing_to_send");
  if (!deps.attachments) return designFailure("unavailable");
  const url = pathToFileURL(page.abs).href;
  try {
    for (const pin of send.pins) {
      const summary = await deps.attachments.admitReference({
        sessionId: deps.store.getState().sessionId,
        label: pin.label,
        markdown: pin.markdown,
        reference: {
          kind: "browser_element",
          url,
          tag: pin.tag,
          selector: pin.selector,
          name: pin.label,
          ...(pin.scoped ? { selectors: [pin.selector] } : {})
        }
      });
      admitted.push(summary.id);
    }
  } catch (error) {
    noteSuppressedError("design-comment-send.admit", error, "best-effort");
    return {
      ...designFailure("request_failed", undefined, { detail: unknownErrorMessage(error) })
    };
  }
  const sent = await admitSendOnce(deps, { text: send.text, attachments: admitted }, signal);
  if (!sent.success) return sendOutcome(sent, {});
  const file = markSent(page.abs, send.ids);
  // Pins live under `.mokun/`, which the watcher skips.
  deps.notifyWorkspaceFilesChanged?.([artifactCommentsPath(page.abs)]);
  return sendOutcome(sent, {
    sentIds: send.ids,
    queued: sent.queued === true,
    revision: file.revision,
    comments: file.comments
  });
}
