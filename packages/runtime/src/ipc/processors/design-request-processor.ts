import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { resolveChatFileAcrossRoots } from "../../chat/chat-files.js";
import { readHtmlTitle } from "../../chat/chat-artifact-previews.js";
import { designFailure } from "../../design/design-error.js";
import { parseClientDesignMoment } from "../../design/design-moments.js";
import { designStrings, resolveDesignLocale } from "../../design/design-locale-strings.js";
import { parseDesignViewState, type DesignViewState } from "../../design/design-view-state.js";
import {
  designActionAttachesRender,
  designActionMessage,
  designActionReferenceMarkdown,
  designPageLabel,
  isDesignActionKind,
  isDesignVariantAxis,
  parseRestyleChanges,
  renderPageForReview,
  type DesignActionKind,
  type DesignRequestPage,
  type DesignVariantWish
} from "../../design/design-requests.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { previewTakeOver, takeOver } from "./design-take-over.js";
import { IPC_DESIGN_REQUEST_METHODS, type IpcActionResult, type IpcMethod } from "../protocol.js";
import { throwIfIpcActionAborted } from "../ipc-action-deadline.js";
import { canvasPageKindAnswer } from "../canvas-page-kind.js";
import { compareMockupWithApp } from "./design-compare-app.js";
import { admitDesignElementReference } from "./design-element-reference.js";
import {
  DESIGN_QUICK_EDIT_KIND,
  parseQuickEditRequest,
  tryQuickEdit
} from "./design-quick-edit.js";
import { designMomentSink, isHtmlRef } from "./design-page-access.js";
import {
  addDesignSystemToLibrary,
  designPageVersions,
  editDesignPage
} from "./design-page-edit.js";
import { listAlikeDesignElements } from "./design-page-alike.js";
import { sendArtifactComments } from "./design-comment-send.js";
import { sendOutcome, type RequestOutcome } from "./design-send-outcome.js";
import { admitSendOnce } from "./generation-send.js";

/**
 * A design method runs against ONE conversation for its whole duration: the
 * envelope's chat (the router resolved it) — or the focused one, whose deps
 * follow focus and would otherwise re-point after the first `await` of a slow
 * request. The deps' conversation-bound fields are fixed here.
 */
function pinConversation(deps: IpcServerDeps): IpcServerDeps {
  return Object.create(deps, {
    store: { value: deps.store },
    agentController: { value: deps.agentController },
    checkpointManager: { value: deps.checkpointManager }
  }) as IpcServerDeps;
}

/**
 * `requestDesignAction` (improve, a blend of two pages, a second version) and `sendArtifactComments`
 * (a page's comment pins) — a Design preview request sent into the chat that owns
 * the page. Session-scoped: the envelope names that chat, so a focus change
 * racing the request cannot route it elsewhere. The page edits, versions and
 * library import live in `design-page-edit.ts`.
 */
export async function handleDesignRequestAction(
  context: { deps: IpcServerDeps; signal?: AbortSignal },
  method: string,
  params: unknown
): Promise<IpcActionResult> {
  if (!IPC_DESIGN_REQUEST_METHODS.has(method as IpcMethod)) return { handled: false };
  const deps = pinConversation(context.deps);
  if (method === "editDesignPage") return editDesignPage(deps, params);
  if (method === "listAlikeDesignElements") return listAlikeDesignElements(deps, params);
  if (method === "reportDesignTiming") return reportDesignTiming(deps, params);
  if (method === "admitDesignElementReference") return admitDesignElementReference(deps, params);
  if (method === "addDesignSystemToLibrary") return addDesignSystemToLibrary(deps, params);
  if (method === "previewTakeOver") return previewTakeOver(deps, params);
  if (method === "takeOver") return takeOver(deps, params);
  if (method === "canvasPageKind") return canvasPageKindAnswer(deps, params);
  if (method === "compareMockupWithApp") return compareMockupWithApp(deps, params);
  if (method === "listDesignPageVersions" || method === "restoreDesignPageVersion") {
    return designPageVersions(deps, method, params);
  }
  if (method === "sendArtifactComments") {
    return idempotentRequest(deps, params, "design-comments", (admitted) =>
      sendArtifactComments(deps, isRecord(params) ? params : {}, context.signal, admitted)
    );
  }
  return idempotentRequest(deps, params, "design-request", (admitted) =>
    buildAndSend(deps, params, context.signal, admitted)
  );
}

/** `reportDesignTiming` — a moment only the client sees (its preview painted), recorded like the runtime's own. */
function reportDesignTiming(
  deps: Pick<IpcServerDeps, "agentController">,
  params: unknown
): IpcActionResult {
  const moment = parseClientDesignMoment(params);
  if (!moment) return { handled: true, result: designFailure("invalid_params") };
  designMomentSink(deps)(moment);
  return { handled: true, result: { success: true } };
}

/**
 * Idempotent on the optional `clientMessageId`: a retried request answers with
 * the first one's outcome (`duplicate: true`) without rendering, admitting or
 * sending again. Attachments admitted for a request that then failed or was
 * abandoned are released.
 */
async function idempotentRequest(
  deps: Pick<IpcServerDeps, "agentController" | "attachments">,
  params: unknown,
  scope: string,
  run: (admitted: string[]) => Promise<RequestOutcome>
): Promise<IpcActionResult> {
  const clientMessageId = isRecord(params) ? params.clientMessageId : undefined;
  const ledger = deps.agentController.composerAdmissions;
  if (typeof clientMessageId !== "string" || !clientMessageId || !ledger) {
    return { handled: true, result: await releasingOnFailure(deps, run) };
  }
  const admission = await ledger.admitOnce(
    `${scope}:${clientMessageId}`,
    () => releasingOnFailure(deps, run),
    (outcome) => outcome.success
  );
  return {
    handled: true,
    result: admission.duplicate ? { ...admission.result, duplicate: true } : admission.result
  };
}

async function releasingOnFailure(
  deps: Pick<IpcServerDeps, "attachments">,
  run: (admitted: string[]) => Promise<RequestOutcome>
): Promise<RequestOutcome> {
  const attachments: string[] = [];
  try {
    const outcome = await run(attachments);
    if (!outcome.success) await releaseAttachments(deps, attachments);
    return outcome;
  } catch (error) {
    await releaseAttachments(deps, attachments);
    throw error;
  }
}

async function releaseAttachments(
  deps: Pick<IpcServerDeps, "attachments">,
  ids: readonly string[]
): Promise<void> {
  for (const id of ids) {
    try {
      await deps.attachments?.detach(id);
    } catch (error) {
      noteSuppressedError("design-request-processor.release-attachment", error, "best-effort");
    }
  }
}

/**
 * The user's own words in this chat (never harness notices), newest first —
 * the language detector reads from the start, so the latest messages decide.
 */
function recentUserText(deps: Pick<IpcServerDeps, "store">): string {
  return deps.store
    .getState()
    .messages.filter((message) => message.role === "user" && message.audience !== "control")
    .map((message) => message.text)
    .reverse()
    .join("\n");
}

/**
 * A page the request names, as a reference chip (the page's title) whose
 * Markdown tells the model the exact file and the request's constraints. The
 * details ride on the first page's reference only.
 */
async function admitPageReference(
  deps: Pick<IpcServerDeps, "attachments">,
  sessionId: string,
  kind: DesignActionKind,
  entry: DesignRequestPage,
  page: DesignRequestPage,
  other: DesignRequestPage | undefined,
  extra: Parameters<typeof designActionReferenceMarkdown>[3] & { view: DesignViewState | null }
): Promise<string> {
  const label = designPageLabel(entry);
  const markdown =
    entry === page
      ? designActionReferenceMarkdown(kind, page, other, extra)
      : `# Second design page of the request\n\n- Page: \`${entry.ref}\` (absolute: \`${entry.absolutePath}\`)\n`;
  const summary = await deps.attachments!.admitReference({
    sessionId,
    label,
    markdown,
    // The whole page as it shows in the preview — every client renders it as a reference chip.
    reference: {
      kind: "browser_element",
      url: pathToFileURL(entry.absolutePath).href,
      ...(entry.title ? { title: entry.title } : {}),
      tag: "html",
      selector: "html",
      name: label
    }
  });
  return summary.id;
}

/** The request's pages, resolved in the chat that owns them. */
function resolveRequestPages(
  deps: Pick<IpcServerDeps, "resolveChatProjectRoots">,
  sessionId: string,
  args: Record<string, unknown>,
  kind: DesignActionKind
): { page: ResolvedPage; other?: ResolvedPage } | DesignFailureResult {
  const resolve = (owner: string, ref: string): ResolvedPage => {
    const file = resolveChatFileAcrossRoots(
      deps.resolveChatProjectRoots?.(owner) ?? [],
      owner,
      ref
    );
    if (!existsSync(file.abs)) throw new Error(`No page at ${file.ref}`);
    const title = readHtmlTitle(file.abs);
    return {
      ref: file.ref,
      absolutePath: file.abs,
      projectRoot: file.projectRoot,
      ...(title ? { title } : {})
    };
  };
  try {
    const page = resolve(sessionId, String(args.ref));
    if (kind !== "blend") return { page };
    // The second page may come from another chat of the same project (the variant grid spans them).
    const owner =
      typeof args.otherSessionId === "string" && args.otherSessionId.trim()
        ? args.otherSessionId.trim()
        : sessionId;
    const other = resolve(owner, String(args.otherRef));
    return other.absolutePath === page.absolutePath
      ? designFailure("invalid_params")
      : { page, other };
  } catch (error) {
    noteSuppressedError("design-request-processor.resolve-page", error, "probe");
    return designFailure("page_not_found");
  }
}

type ResolvedPage = DesignRequestPage & { projectRoot: string };
type DesignFailureResult = ReturnType<typeof designFailure>;

/** The axis and own words of a `variant` request; undefined without a known axis. */
function variantWish(args: Record<string, unknown>): DesignVariantWish | undefined {
  if (!isDesignVariantAxis(args.differ)) return undefined;
  return {
    differ: args.differ,
    ...(typeof args.message === "string" ? { message: args.message } : {})
  };
}

/** Admit the page reference (and render) of a request and send it; ids go to `admitted`. */
async function buildAndSend(
  deps: IpcServerDeps,
  params: unknown,
  signal: AbortSignal | undefined,
  admitted: string[]
): Promise<RequestOutcome> {
  const args = isRecord(params) ? params : {};
  if (args.kind === DESIGN_QUICK_EDIT_KIND) return quickEditRequest(deps, args, signal, admitted);
  const kind = args.kind;
  if (!isDesignActionKind(kind) || !isHtmlRef(args.ref)) return designFailure("invalid_params");
  if (kind === "blend" && !isHtmlRef(args.otherRef)) return designFailure("invalid_params");
  const wish = kind === "variant" ? variantWish(args) : undefined;
  if (kind === "variant" && !wish) return designFailure("invalid_params");
  const sessionId = deps.store.getState().sessionId;
  const pages = resolveRequestPages(deps, sessionId, args, kind);
  if ("success" in pages) return { ...pages };
  const { page, other } = pages;
  const extra = {
    view: parseDesignViewState(args.view),
    changed: kind === "restyle" ? parseRestyleChanges(args.changed) : null,
    differ: wish?.differ ?? null
  };
  const stem = path.basename(page.ref).replace(/\.html?$/i, "");
  let rendered = false;
  try {
    if (deps.attachments) {
      for (const entry of other ? [page, other] : [page]) {
        admitted.push(await admitPageReference(deps, sessionId, kind, entry, page, other, extra));
      }
    }
    if (designActionAttachesRender(kind) && deps.attachments) {
      const png = await renderPageForReview(page.absolutePath, undefined, signal);
      if (png) {
        const summary = await deps.attachments.admit({
          sessionId,
          data: png.toString("base64"),
          filename: `${stem}-render.png`,
          origin: "inline"
        });
        admitted.push(summary.id);
        rendered = true;
      }
    }
  } catch (error) {
    return {
      ...designFailure("request_failed", undefined, { detail: unknownErrorMessage(error) })
    };
  }
  const language = resolveDesignLocale(args.locale, recentUserText(deps));
  const sent = await admitSendOnce(
    deps,
    {
      text: designActionMessage(kind, designStrings(language), wish),
      ...(admitted.length > 0 ? { attachments: admitted } : {})
    },
    signal
  );
  return sendOutcome(sent, { queued: sent.queued === true, screenshot: rendered });
}

/**
 * A small selection-scoped change: the warm side call first (`design-quick-edit.ts`),
 * and when the lane does not apply it — whatever the reason — the same request as
 * an ordinary turn: the selection as a reference chip, the sentence as the message.
 */
async function quickEditRequest(
  deps: IpcServerDeps,
  args: Record<string, unknown>,
  signal: AbortSignal | undefined,
  admitted: string[]
): Promise<RequestOutcome> {
  const request = parseQuickEditRequest(args);
  if (!request) return designFailure("invalid_params");
  const lane = await tryQuickEdit(deps, request, signal);
  // A cancelled sentence is not sent on as a turn.
  throwIfIpcActionAborted(signal, "requestDesignAction");
  if (lane.applied) {
    return {
      success: true,
      fellBack: false,
      edits: lane.edits,
      queued: false,
      screenshot: false,
      ...(lane.modifiedAtMs !== undefined ? { modifiedAtMs: lane.modifiedAtMs } : {}),
      ...(lane.runId ? { runId: lane.runId } : {})
    };
  }
  const { ref, elements, element, view, surface } = args;
  const admission = await admitDesignElementReference(deps, {
    ref,
    elements,
    element,
    view,
    surface
  });
  const reference = (admission.handled ? admission.result : undefined) as
    { success?: boolean; id?: unknown } | undefined;
  if (reference?.success !== true || typeof reference.id !== "string") {
    return designFailure("request_failed");
  }
  admitted.push(reference.id);
  const sent = await admitSendOnce(deps, { text: request.sentence, attachments: admitted }, signal);
  return sendOutcome(sent, { fellBack: true, reason: lane.reason, queued: sent.queued === true });
}
