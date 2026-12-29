/** The methods on one page: editing, versions, tokens, comparing and taking over a newer copy. */

import type { Lineage } from "../../tools/artifact/artifact-lineage.js";
import type { DesignPageChange } from "./design-history-methods.js";
import type { DesignPageEditWire } from "./design-edit-wire.js";
import type { AttachResult, DesignResultCode } from "./wire-types.js";

/** One element that differs between a copied page and its source (`previewTakeOver`). */
export type DesignTakeOverChange = import("../../design/design-merge3-changes.js").MergeChange;

/** One style difference of a mockup-versus-app comparison (`compareMockupWithApp`). */
export type CompareDifference =
  import("../processors/design-compare-differences.js").CompareDifference;

export interface IpcDesignPageMethods {
  /**
   * Edit mode / Tweaks (`design/design-edits.ts`): a style change of a picked
   * element (with `alike`, of every element of its kind), a text change, design-token values, or a value of a tweak the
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
   * `slides` (`design/design-slide-edit.ts`) deletes or duplicates (`action`) the
   * deck slides `selectors` name (the `selector` of `getDesignDeckNotes`), speaker
   * notes included; copies land after the last named slide with a `data-slide-id`
   * of their own. One step, no `preview`; refused with `deck_slide_not_found` or
   * `deck_last_slide` (a deck keeps at least one slide).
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
   * The elements of the page's source that are the same kind as the one `selector` names
   * (`design/design-alike-elements.ts`), for a change to all of them. `selectors` are those a change
   * of `props` reaches, the named one first; `kept` those that set one of `props` differently and are
   * left as they are (empty without `props`). `own` is what the named element sets itself: a client
   * keeps the first answer's for a selection and sends it as `previous`, here and with the edit.
   * Fails `edit_alike_too_many` when the page has more than one change may reach. Writes nothing.
   */
  listAlikeDesignElements: {
    params: {
      ref: string;
      selector: string;
      props?: Record<string, string>;
      previous?: Record<string, string>;
    };
    result: {
      success: boolean;
      selectors?: string[];
      kept?: string[];
      own?: Record<string, string>;
      error?: string;
    } & DesignResultCode;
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
}
