import type { DesignPageChange } from "./design-history-methods.js";
import type { IpcDesignHistoryMethods } from "./design-history-methods.js";
import type { IpcDesignSystemMethods } from "./design-system-methods.js";
import type { IpcDesignPageMethods } from "./design-page-methods.js";
import type { DesignResultCode } from "./wire-types.js";

export type { DesignPageChange };

export interface IpcDesignMethods
  extends IpcDesignHistoryMethods, IpcDesignSystemMethods, IpcDesignPageMethods {
  /**
   * A design project's overview cover: a JPEG of its newest HTML page across
   * all its chats, rendered on request and cached (`projects/design-cover.ts`).
   */
  getDesignProjectCover: {
    params: { id: string };
    result: {
      cover: import("../../projects/design-cover.js").DesignCover | null;
      success?: false;
      error?: string;
    } & DesignResultCode;
  };
  /**
   * A file sent with a new project's brief (`createChatProject` `brief`): kept
   * in the project and admitted by the project's runtime with the brief. `path`
   * is a native picker path; `data` base64 for a paste or drop.
   */
  addChatProjectBriefFile: {
    params: { id: string; path?: string; data?: string; filename?: string };
    result: { success: boolean; error?: string } & DesignResultCode;
  };
  /**
   * "Continue in Code" (`projects/design-handoff.ts`): the design system and every
   * design's newest pages gathered into the picked code folder `target`
   * (`<target>/.mokun/design-handoff/<project>/`) with a HANDOFF.md, and the
   * prompt for that folder's Code tab composer (names the hand-off relative to `target`).
   */
  prepareDesignHandoff: {
    params: { id: string; target: string };
    result: {
      success: boolean;
      dir?: string;
      target?: string;
      prompt?: string;
      designs?: number;
      /**
       * Present when this hand-off replaced an earlier one of the same design in
       * the folder (`design/design-handoff-delta.ts`): the file counts that
       * differ since, which HANDOFF.md lists by path; `prompt` then asks for
       * only those changes. Absent on a first hand-off.
       */
      sinceLast?: { added: number; changed: number; removed: number };
      error?: string;
    } & DesignResultCode;
  };
  /**
   * A Design preview request (`design/design-requests.ts`): `improve`, a
   * `blend` of two pages, a `restyle`, or a `variant`, sent as a user message into the
   * chat that owns the page (envelope `sessionId`).
   */
  requestDesignAction: {
    /**
     * `improve` edits the page with the rendered page attached; `blend` combines
     * `ref` with `otherRef` (from `otherSessionId`'s chat when another chat wrote
     * it) into a new page. `restyle` rebuilds `ref` and the other pages of its
     * design that still use `changed` (the page's `drift`: `components` and
     * `tokens` the design system's source changed; at most a dozen names each)
     * against the system as it is now, in place. `variant` writes a second
     * version of `ref` as a new page beside it that differs in `differ`
     * (required; `message` = the user's own words, appended to the visible
     * sentence) and leaves `ref` unchanged. `locale` (BCP-47, the client's UI locale) picks the
     * language of the sentence the user sees (`design/design-locale-strings.ts`;
     * else the chat's language, else English); the page reference stays English.
     * `view` = what the preview shows (version, slide, film time, device), worded
     * onto the page line of the reference.
     * `quickEdit` = the fast lane for a small change to a selection: `elements`
     * (the picks, as `admitDesignElementReference` takes them) and `message`
     * (the user's sentence) instead of a canned request. The runtime asks the
     * model once on the live conversation (a warm side call), checks the answer
     * against the page file and writes it as one undoable change of the page
     * (`design/design-quick-edit.ts`); `fellBack: true` (with a `reason`) means
     * it sent the same request as an ordinary turn instead (`queued` as for
     * any send). `edits` = replacements applied, `modifiedAtMs` = the page's
     * new baseline; the page change reaches the preview like any write.
     * `runId` (applied only): the run that wrote it — the page before it is
     * `listDesignPageVersions` / `?version=<runId>`, `undoDesignPage` takes it back.
     * The request is the job; aborting it cancels (nothing is written or sent on).
     * After `fellBack` the job is an ordinary turn (`cancel` stops it).
     */
    params: {
      kind: "improve" | "blend" | "restyle" | "variant" | "quickEdit";
      /** `variant`: what the second version differs in. */
      differ?: import("../../design/design-requests.js").DesignVariantAxis;
      /** `restyle`: what changed in the system (a page's `drift`). */
      changed?: { components?: string[]; tokens?: string[] };
      /** `quickEdit`: the picks and where they were made. */
      elements?: unknown[];
      surface?: "design" | "canvas";
      ref: string;
      view?: import("../../design/design-view-state.js").DesignViewState;
      otherRef?: string;
      otherSessionId?: string;
      message?: string;
      locale?: string;
      /**
       * Names this request: a repeat with the same id (a retry after a lost
       * answer) answers the first outcome with `duplicate: true` and renders,
       * admits and sends nothing again.
       */
      clientMessageId?: string;
    };
    result: {
      success: boolean;
      queued?: boolean;
      screenshot?: boolean;
      duplicate?: boolean;
      /** `quickEdit`: the lane did not apply; the request went as an ordinary turn. */
      fellBack?: boolean;
      reason?: string;
      edits?: number;
      modifiedAtMs?: number;
      runId?: string;
      error?: string;
      code?: string;
    };
  };
  /**
   * A page's comment pins sent as one chat message into the chat named by the
   * envelope `sessionId` (`ipc/processors/design-comment-send.ts`: the
   * message is the user's own words — one pin's text, or a `<label>: <text>`
   * line per pin — and each pin rides as a reference chip naming its element).
   * `sessionId` / `path` name the page as `listArtifactComments` does; `pinIds`
   * absent = every sendable pin. The sent pins are marked `sent` and answered
   * with the current `revision` / `comments`. Fails `nothing_to_send` when no
   * pin is sendable; `clientMessageId` makes a retry answer `duplicate: true`.
   */
  sendArtifactComments: {
    params: { sessionId: string; path: string; pinIds?: string[]; clientMessageId?: string };
    result: {
      success: boolean;
      sentIds?: string[];
      queued?: boolean;
      revision?: number;
      comments?: import("../../chat/artifact-comments.js").HtmlArtifactComment[];
      duplicate?: boolean;
      error?: string;
      code?: string;
    };
  };
  /**
   * A design moment only the client sees, for the speed report
   * (`design/design-moments.ts`, `mokun hardening design-moments`): the wait
   * from the user's action to the preview having painted its result, in the
   * chat of the envelope `sessionId`. `moment`: `draft_painted` (submit → the
   * first draft shows), `refine_painted` (a refine's result shows),
   * `edit_painted` (an edit / tweak / gesture → painted), `history_painted`
   * (undo / redo → repainted); `variant` a lower-case token (`undo`, `redo`, an
   * edit kind); `outcome` `failed` when the result never painted. Fire and
   * forget; recorded on the trace split by the runtime's serving class.
   */
  reportDesignTiming: {
    params: { moment: string; durationMs: number; variant?: string; outcome?: "ok" | "failed" };
    result: { success: boolean; error?: string; code?: string };
  };
}
