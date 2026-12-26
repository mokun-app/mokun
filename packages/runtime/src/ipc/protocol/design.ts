import type { Lineage } from "../../tools/artifact/artifact-lineage.js";
import type { DesignErrorCode } from "../../design/design-error.js";
import type { DesignPackCatalog } from "../../design/design-pack.js";
import type { DesignPageChange } from "./design-history-methods.js";
import type { IpcDesignHistoryMethods } from "./design-history-methods.js";
import type { DesignPageEditWire } from "./design-edit-wire.js";
import type { AttachResult } from "./wire-types.js";

/**
 * A failed design method result also carries `code` (stable, language-free) and
 * `error` in the caller's UI language (`design/design-error.ts`). Errors that
 * come from a dependency (a fetch, an import) have no `code` yet.
 */
type DesignResultCode = { code?: DesignErrorCode };

export type { DesignPageChange };

/** One element that differs between a copied page and its source (`previewTakeOver`). */
export type DesignTakeOverChange = import("../../design/design-merge3-changes.js").MergeChange;

/** One style difference of a mockup-versus-app comparison (`compareMockupWithApp`). */
export type CompareDifference =
  import("../processors/design-compare-differences.js").CompareDifference;

export interface IpcDesignMethods extends IpcDesignHistoryMethods {
  /** The staged Design tab pack: output types, templates, design systems (`available: false` without a pack). */
  getDesignPack: { params: undefined; result: DesignPackCatalog };
  /**
   * A start-page catalog preview (`design/design-catalog-preview.ts`): a pack
   * template's example page rendered, or a design system's specimen card drawn
   * from its tokens. Base64 JPEG; null for an unknown id or without Chromium.
   * Cached per pack version / system files.
   */
  getDesignCatalogPreview: {
    /**
     * `locale` (BCP-47, the client's) words a system specimen's button. `system`
     * (pack or library system id) draws a template tile in that system; ignored
     * for a system card and for a system that is unknown or has no stylesheet.
     */
    params: { kind: "template" | "system"; id: string; locale?: string; system?: string };
    result: { success: boolean; jpeg: string | null; error?: string } & DesignResultCode;
  };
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
   * Import a user-picked design system (folder, `.zip`, Markdown file or
   * Figma `.fig`; a native picker path) into the design-system library
   * (`design/design-system-library.ts`); `getDesignPack` lists it after the
   * pack systems until `removeDesignSystem`.
   */
  importDesignSystem: {
    /**
     * `locale` (BCP-47, the client's) words the catalog picture drawn as the
     * import's last phase. While it runs, its phase rides the state snapshot's
     * `designSystemImportProgress` (`design/design-system-import-progress.ts`).
     */
    params: { path: string; locale?: string };
    result: {
      success: boolean;
      system?: import("../../design/design-system-library.js").ImportedDesignSystem;
      /**
       * What the source could not carry over (no renderer, vector pictures, fonts a
       * .fig lacks, …), absent for a clean import: a stable `code`, the `args` its
       * phrase names and `text` in the caller's UI language (`design/design-warning.ts`).
       */
      warnings?: import("../../design/design-warning.js").DesignWarning[];
      error?: string;
    } & DesignResultCode;
  };
  /**
   * "Set up your design system": fetch the GitHub sources shallow
   * (`design/design-sources.ts`), capture the website addresses once
   * (`design/design-website-capture.ts`), read the `.fig` files into draft
   * design-system folders and word the brief for the design_system skill
   * (`design/design-sources-setup.ts`). The client creates the project and
   * adds `files` as brief files and `readOnlyPaths` as read-only paths.
   */
  prepareDesignSystemSetup: {
    params: {
      name: string;
      blurb?: string;
      notes?: string;
      githubUrls?: string[];
      /** Website addresses (https), each captured once as a source. */
      urls?: string[];
      folders?: string[];
      figFiles?: string[];
      /** PowerPoint templates (`.potx` / `.pptx`), each read into a draft design system. */
      officeFiles?: string[];
      assetFiles?: string[];
    };
    result: {
      success: boolean;
      brief: string;
      readOnlyPaths: string[];
      files: string[];
      warnings: string[];
      error?: string;
    } & DesignResultCode;
  };
  /**
   * "Set up your design system" in one host-side step: `prepareDesignSystemSetup`,
   * then the CLI creates the `design_system` project with the brief and
   * attaches the brief files and read-only paths itself — no client relays a
   * path. `prepareDesignSystemSetup` + the client-side attach stays for one
   * release.
   */
  createDesignSystemSetupProject: {
    params: {
      name: string;
      blurb?: string;
      notes?: string;
      githubUrls?: string[];
      /** Website addresses (https), each captured once as a source. */
      urls?: string[];
      folders?: string[];
      figFiles?: string[];
      /** PowerPoint templates (`.potx` / `.pptx`), each read into a draft design system. */
      officeFiles?: string[];
      assetFiles?: string[];
      icon?: string;
      color?: string;
    };
    result: { success: boolean; project?: unknown; warnings: string[]; error?: string };
  };
  /**
   * Fetch (or re-fetch = refresh) one design source into
   * `<configDir>/design-sources/`: a GitHub URL
   * `https://github.com/<owner>/<repo>[/tree/<ref>[/<dir>]]` clones shallow
   * (`<slug>`), any other https address is captured as a website
   * (`web/<slug>`, `kind: "website"`); `path` is then added as a project's
   * read-only path.
   */
  fetchDesignSource: {
    params: { url: string };
    result: {
      success: boolean;
      path?: string;
      url?: string;
      commit?: string;
      kind?: "website";
      error?: string;
    } & DesignResultCode;
  };
  /**
   * A Design preview request (`design/design-requests.ts`): `improve`, a
   * `blend` of two pages, or a `restyle`, sent as a user message into the
   * chat that owns the page (envelope `sessionId`).
   */
  requestDesignAction: {
    /**
     * `improve` edits the page with the rendered page attached; `blend` combines
     * `ref` with `otherRef` (from `otherSessionId`'s chat when another chat wrote
     * it) into a new page. `restyle` rebuilds `ref` and the other pages of its
     * design that still use `changed` (the page's `drift`: `components` and
     * `tokens` the design system's source changed; at most a dozen names each)
     * against the system as it is now, in place. `locale` (BCP-47, the client's UI locale) picks the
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
      kind: "improve" | "blend" | "restyle" | "quickEdit";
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
   * Edit mode / Tweaks (`design/design-edits.ts`): a style change of a picked
   * element, a text change, design-token values, or a value of a tweak the
   * page declares itself (`design/design-tweaks.ts`; `value` by kind: range
   * number, select option value, toggle boolean, color text). `preview` writes nothing
   * and answers `css` — the full preview stylesheet (every saved edit plus
   * this one) the client shows through the design preview agent
   * (`setPreviewStyles`; cancel = `css: null`). Otherwise the change is written
   * (checkpointed) into the page of the chat named by the envelope `sessionId`
   * (in a code session: a mockup of its workspace, `ref` its route path).
   * The direct-manipulation kinds (`reorder`, `spacing`, `resize`, `align`;
   * `design/design-direct-edit.ts`) are the `edit` of the agent's `directEdit`
   * message passed on as it is; each write is a step of its own (one undo takes
   * back one gesture), and its answer carries `css` — the saved rules, for the
   * preview — beside `modifiedAtMs`. `reorder` has no `preview`; its optional `with` names siblings that
   * move with `selector` as one block (a deck strip's slide selection), landing after it in that order.
   * `text` with `from`/`to` changes the text of a leaf element. `text` with `runs` changes a line that carries
   * inline markup (`<h3><strong>A:</strong> b</h3>`): `selector` names exactly one element whose children are
   * only inline phrasing elements (`TEXT_RUN_INLINE_TAGS`), `runs` holds one `{ from, to }` per own non-whitespace
   * text node in document order (the agent's `runs`). Each node must still read `from` (else `edit_text_changed`),
   * the count must match (else `edit_text_split`); only the node text is replaced, its surrounding whitespace,
   * the markup and the attributes stay. Neither form has a `preview`.
   * `notes` (`design/design-deck-notes-edit.ts`) rewrites the speaker notes of
   * the slide at zero-based `slide` of the page's first deck stage (the order of
   * `getDesignDeckNotes`): `notes` is plain text, one `<p>` per non-blank line;
   * empty text removes the notes. A step of its own, no `preview`; refused with
   * `deck_not_found` (no stage) or `deck_slide_not_found` (index out of range).
   * `image` (the `<img>` a pick names, `picked.image.selector`) replaces the file with
   * an `attach`ed image (`attachmentId`; PNG, JPEG, WebP, GIF, AVIF), written as
   * `images/<name>` beside the page in the run of the `src` change; `attribute` sets
   * `alt` (empty = decorative). No `preview`; codes `edit_not_an_image`,
   * `edit_image_refused`. The fit is a `style` edit of `object-fit`.
   */
  editDesignPage: {
    params: {
      ref: string;
      edit: DesignPageEditWire;
      preview?: boolean;
      /**
       * The page's `modifiedAt` as the client last saw it (a listing, or the
       * previous answer's `modifiedAtMs`): when the page changed since, the
       * answer is `code: "stale"` and nothing is written. `text.selector` is
       * the picker's selector of the element that shows `from`.
       */
      expectedModifiedAtMs?: number;
    };
    result: {
      success: boolean;
      css?: string;
      /**
       * Preview of an attribute tweak: the `<html>` attribute to show (null =
       * removed) through the agent's `setPreviewAttributes`.
       */
      attributes?: Record<string, string | null>;
      /** The page's new modification time after a write — the next change's baseline. */
      modifiedAtMs?: number;
      error?: string;
      code?: string;
    };
  };
  /**
   * A design page's earlier versions in the chat of the envelope `sessionId`:
   * the state before every run that changed it, newest first (`snapshotPath`
   * opens in the pane; absent when the run created the page). In a code
   * session `ref` is a mockup's route path (`@fs/<path>` below
   * `<workspace>/.mokun/mockups/`). Each entry is the page BEFORE one change: `by` says
   * who made it (`mokun` for any model run, a quick edit included), `kind` what it was
   * (as `designPageHistory`); `runId` is `?version=` and `restoreDesignPageVersion`'s.
   */
  listDesignPageVersions: {
    params: { ref: string };
    result: {
      success: boolean;
      versions?: Array<{
        runId: string;
        label: string;
        startedAt: number;
        existed: boolean;
        by: "user" | "mokun";
        kind: DesignPageChange["kind"];
        snapshotPath?: string;
      }>;
      error?: string;
    };
  };
  /**
   * The kind of the page the Canvas shows (an HTML page, or a `.pptx`), in the chat of the envelope
   * `sessionId` (`ipc/canvas-page-kind.ts`): `chat.page` (a chat's
   * `artifacts/` page), `design.page` (a project `library/` page),
   * `code.mockup` (`<workspace>/.mokun/mockups/**` of a code session) or
   * `repo.page` (any other page the preview route serves) or `office.file` (a
   * PowerPoint file of the chat or of the granted workspace: Open in Design is
   * its only tool). The kind's tools and
   * routes are `pageKinds` in `contracts/ui-actions.json`; a client never
   * derives it from a path. `modifiedAtMs` is the file's write time, the
   * baseline an edit of the page names (`editDesignPage`
   * `expectedModifiedAtMs`). `page_not_found` for a file that is no page of
   * this session.
   */
  canvasPageKind: {
    params: { ref: string };
    result: {
      success: boolean;
      kind?: "chat.page" | "design.page" | "code.mockup" | "repo.page" | "office.file";
      modifiedAtMs?: number;
      error?: string;
      code?: string;
    };
  };
  /**
   * The Canvas's "Compare with the running app" for a code session's mockup
   * (`code.mockup` page `ref`): the page against the running route at `url`,
   * at the Canvas's `device` (absent = the default window), through the verify
   * core's `compare_to` (`ipc/processors/design-compare-app.ts`). Only a
   * loopback `url` loads unasked; any other host needs `confirmedHost` set to
   * that host (the user's confirmation), or the answer is
   * `compare_host_unconfirmed` with `host`. Both pictures are base64 PNG;
   * `differences` list what each side uses, in plain-word subject / property
   * ids the clients translate, `omitted` the ones over the cap. Codes:
   * `invalid_params`, `page_not_found`, `url_invalid`, `url_refused`,
   * `compare_host_unconfirmed`, `compare_failed`. Report only.
   */
  compareMockupWithApp: {
    params: {
      ref: string;
      url: string;
      confirmedHost?: string;
      device?: "phone" | "tablet" | "desktop";
    };
    result: {
      success: boolean;
      identical?: boolean;
      differences?: CompareDifference[];
      omitted?: number;
      appUrl?: string;
      mockupPngBase64?: string;
      appPngBase64?: string;
      host?: string;
      error?: string;
      code?: string;
    };
  };
  /**
   * An element the user picked in the native Design preview (the design
   * preview agent's `picked` facts, `contracts/design-preview-agent.json`) as a
   * composer reference chip of the chat named by the envelope `sessionId` —
   * validated and described in the runtime, admitted like `browserPanePick`'s
   * reference (same result). `selector` / `label` are derived from `element`.
   */
  admitDesignElementReference: {
    /** `surface`: where the pick happened (Design preview by default, or the chat Canvas). */
    params: {
      ref: string;
      element: unknown;
      selector?: string;
      label?: string;
      surface?: "design" | "canvas";
    };
    result: AttachResult | { success: false; error: string };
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
  /**
   * What taking over the newer version of a copied HTML page (a chat's
   * `artifacts/` page or a library page whose copy keeps a lineage) would do,
   * in the chat of the envelope `sessionId`; nothing is written. A three-way
   * merge per element against the page the copy started from: `changes` lists
   * each element that differs (data only — `tag` and shown `text`, clients word
   * it; `id` is opaque, stable for the same pages), with `side` `theirs` (only
   * the source changed it: taken), `ours` (only the copy did: kept) or `both`
   * (a conflict the user decides). `counts` is exact even when `changes` is cut
   * (`truncated`). `twoWay`: the copy kept no base, every difference is `both`.
   * `upToDate`: the two pages are identical. `modifiedAtMs` is the baseline for
   * `takeOver`'s `expectedModifiedAtMs`. Codes: `not_a_copy`, `source_gone`,
   * `page_not_found`, `invalid_params`.
   */
  previewTakeOver: {
    params: { ref: string };
    result: {
      success: boolean;
      changes?: DesignTakeOverChange[];
      truncated?: boolean;
      counts?: { theirs: number; ours: number; both: number };
      conflicts?: boolean;
      twoWay?: boolean;
      upToDate?: boolean;
      lineage?: Lineage;
      modifiedAtMs?: number;
      error?: string;
      code?: string;
    };
  };
  /**
   * Take the newer version of a copied page over as ONE new, undoable version
   * of the page (the page's own undo takes it back) and make the copy current.
   * `theirs`: the merge, each conflict as `resolutions[id]` says (the rest to
   * theirs); `ours`: keep the page, only make the copy current; `both`: the
   * merge keeping ours where unresolved, and the source page as it is next to
   * it as a sibling variant (`variantRef`). `expectedModifiedAtMs`: the page as
   * the client saw it in `previewTakeOver`. Codes as `previewTakeOver`, plus
   * `stale`, `page_busy`, `save_failed`.
   */
  takeOver: {
    params: {
      ref: string;
      choice: "theirs" | "ours" | "both";
      resolutions?: Record<string, "theirs" | "ours">;
      expectedModifiedAtMs?: number;
    };
    result: {
      success: boolean;
      /** False when the page needed no change (only the copy's base moved). */
      written?: boolean;
      modifiedAtMs?: number;
      variantRef?: string;
      error?: string;
      code?: string;
    };
  };
  /**
   * A design-system project's result into the library: the folder of the
   * named page (its `DESIGN.md` + specimen) through the design-system importer.
   */
  addDesignSystemToLibrary: {
    params: { ref: string };
    result: { success: boolean; id?: string; title?: string; error?: string };
  };
  /**
   * A design page's tokens for Tweaks: `:root` custom properties with their
   * kinds, and the controls the page declares for itself (`tweaks`, each with
   * its current `value`; empty without a declaration).
   */
  getDesignPageTokens: {
    params: { sessionId: string; path: string };
    result: {
      success: boolean;
      tokens?: import("../../design/design-tokens.js").DesignToken[];
      tweaks?: import("../../design/design-tweaks.js").DesignPageTweak[];
      error?: string;
    };
  };
  /**
   * The slides of a deck page (the deck stage's `[data-slide]` sections in
   * order) for a presenter view; `index` is zero-based, `title` the slide's
   * first heading, `notes` its speaker notes as plain lines. A page without a
   * deck stage answers `slides: []`.
   */
  getDesignDeckNotes: {
    params: { sessionId: string; path: string };
    result: {
      success: boolean;
      slides?: import("../../tools/artifact/design-deck-notes.js").DeckSlideNotes[];
      error?: string;
    } & DesignResultCode;
  };
  /** A design system's picker preview (pack or library): entry + its `DESIGN.md` text. */
  getDesignSystemPreview: {
    params: { id: string };
    result: {
      success: boolean;
      preview?: import("../../design/design-system-library.js").DesignSystemPreview;
      error?: string;
    } & DesignResultCode;
  };
  /** Remove an imported system from the library; projects using it keep their copy. */
  removeDesignSystem: {
    params: { id: string };
    result: { success: boolean; error?: string } & DesignResultCode;
  };
  /** Give an imported system another title; its id stays, so projects keep their reference. */
  renameDesignSystem: {
    params: { id: string; title: string };
    result: {
      success: boolean;
      system?: import("../../design/design-system-library.js").ImportedDesignSystem;
      error?: string;
    } & DesignResultCode;
  };
}
