import type { ArtifactCommentsResult } from "./wire-types.js";

export interface IpcChatFileMethods {
  // Chat files (`chat/chat-files.ts`): the one catalog of a chat session's
  // files and its project library for every client; refs are `artifacts/…`,
  // `skill_output/…`, `uploads/…` (session) and `library/…` (project).
  //
  // Lineage (`tools/artifact/artifact-lineage.ts`): every copy of an artifact unit (open
  // in Design, a workspace page into Design, a design handed to a chat project
  // or to code, a chat promotion) records where it came from in
  // `<copy root>/.mokun/lineage.json`; `lineage` is that record, optional on
  // every file of a copy: `source` {kind chat|design|library|workspace,
  // projectId?, sessionId?, ref?, path?, title?, folderName?}, `base` {hash,
  // modifiedAt} (the source unit's version at copy time — a source whose
  // version differs is newer), `target` {kind design|library|code, ref, …},
  // `at` (ISO). A copy, never a live link. On library files the older
  // `sourceSessionId` and `handedOffFrom` are derived from it.
  //
  // Origin (`chat/library-origin.ts`): every library entry of both listings may
  // carry `origin`, the one structured answer to "from where?": `{ kind: "chat",
  // sessionId }` (kept or promoted from a chat; `sessionTitle` names it in
  // `listProjectArtifacts`), `{ kind: "design", designProjectId, designName,
  // folderName? }` (a design handed off), `{ kind: "automation", name }` (an
  // automation's delivered answer under `library/agent-runs/<name>/`) or `{ kind:
  // "user" }` (added through `addChatProjectLibraryFile`). Absent when nothing
  // records it (an older entry): clients show no source rather than guess.
  //
  // Lineage facts (`chat/artifact-lineage-facts.ts`): `lineageFacts`, optional
  // beside `lineage` on session, library and preview-page entries, says in data
  // how a copy and its source stand: `sourceNewer` {modifiedAt} (the source's
  // version differs from the copy's `base`), `sourceGone` (true), and, on a
  // source page, `copiesNewer` [{target, modifiedAt}] (copies that changed since
  // they were taken; found through the copies index in Mokun's config dir).
  // Absent when nothing differs, the source cannot be located (a copy taken
  // before the index, in another project) or the listing's check budget is
  // spent. No prose: clients word it.
  listChatFiles: {
    params: { sessionId: string };
    result: {
      success: boolean;
      sessionRoot?: string;
      libraryRoot?: string;
      entries?: import("../../chat/chat-files.js").ChatFileEntry[];
      error?: string;
    };
  };
  /**
   * Library page (`chat/chat-files.ts` `listProjectArtifacts`): project library
   * files plus every chat's deliverables (artifacts, skill output — not
   * uploads), newest first, capped (`truncated`). `scope: "project"` (default)
   * lists `projectId`, else the project the runtime serves; `"all"` lists every
   * chat project, designs left out (they belong to Design mode). Not session-scoped: refs stay relative to the entry's
   * `sessionId` (session area) or project (`library/…`), so promote / remove
   * address that chat. `sessionTitle` comes from the session store when known.
   * Library files the project keeps In context carry `inContext: true` (also in
   * `listChatFiles`; `setChatProjectFileInContext`). The older document copies
   * (`<project>/documents/…`) are listed too, as `area: "document"` entries
   * (`path` relative to the project, `origin` the user, `inContext: true`, no
   * chat-file ref: open them by `absolutePath`).
   */
  listProjectArtifacts: {
    params: { projectId?: string; scope?: "project" | "all" } | undefined;
    result: {
      success: boolean;
      scope?: "project" | "all";
      projects?: Array<{ id: string; name: string; libraryRoot: string }>;
      entries?: Array<
        import("../../chat/chat-files.js").ProjectArtifactEntry & { sessionTitle?: string }
      >;
      truncated?: boolean;
      error?: string;
    };
  };
  /**
   * Design tab preview list (`chat/chat-artifact-previews.ts`): HTML pages
   * grouped by artifact folder — pages of one folder are variants. `scope:
   * "project"` lists every chat of the session's project (each unit names its
   * `sessionId`); the default is the session alone. A page that is a copy
   * carries its `lineage` (see above; the same record for every page of its folder).
   * A unit the chat kept (`promoteChatArtifact`) is listed under the ref the chat
   * knew (`artifacts/…`; `absolutePath` is its library place), so every route
   * that takes a chat ref still resolves it; `scope: "project"` also lists library
   * pages no chat accounts for as `library/<entry>/…` (`unit` `library/<entry>`)
   * under the chat that made them, else the project's first chat. Each page once.
   */
  listChatArtifactPreviews: {
    params: { sessionId: string; scope?: "session" | "project" };
    result: {
      success: boolean;
      units?: import("../../chat/chat-artifact-previews.js").ArtifactPreviewUnit[];
      error?: string;
    };
  };
  /**
   * A design page's thumbnail for the variant grid and the design board's page
   * elements (base64 JPEG; null without Chromium). `device` (`phone`, `tablet`)
   * renders the page at that size; anything else at the desktop viewport.
   */
  getDesignPageThumbnail: {
    params: { sessionId: string; path: string; device?: string };
    result: { success: boolean; jpegBase64?: string | null; error?: string };
  };
  /**
   * The picture of slide `index` (zero-based) of a deck page, for the slide strip
   * (base64 JPEG, ~320 px wide; null without Chromium, for an unreadable page or
   * an index beyond the deck). Pictures are cached per slide content `hash`
   * (`getDesignDeckNotes`), so an edit re-renders only its slide and a reorder
   * none. The slide with that `hash` is answered wherever it stands now; when no
   * slide has it any more that is not an error: the answer is the slide at `index`.
   */
  getDesignDeckThumbnail: {
    params: { sessionId: string; path: string; index: number; hash?: string };
    result: { success: boolean; jpegBase64?: string | null; error?: string };
  };
  /**
   * The design's board (`projects/design-board-file.ts`): a whiteboard of `page`
   * elements in the project library. The first call lays the project's pages
   * out (a row per artifact folder, titled); later calls place pages added
   * since in the next free slot and mark page elements whose page is gone
   * (`missing`, never dropped), saving only when that changed the board. Pages
   * kept off the board (`setDesignPageBoardHidden`) are not on it; `hidden`
   * names them (`<chat id>/<ref>`) so a host can offer `showHiddenDesignPages`. Edit
   * it with the whiteboard IPC (`loadWhiteboard` / `saveWhiteboard` /
   * `renderWhiteboardEditor` / `exportWhiteboard`) using `path` and the same
   * `sessionId`; a page's picture is `getDesignPageThumbnail` with the ref
   * after the chat id in `element.page` and that session id.
   */
  getDesignBoard: {
    params: { sessionId: string; title?: string };
    result: {
      success: boolean;
      path?: string;
      spec?: import("../../whiteboard/whiteboard-spec-types.js").WhiteboardSpec;
      revision?: string;
      created?: boolean;
      added?: string[];
      missing?: string[];
      omitted?: number;
      hidden?: string[];
      /** The tiles and page-to-page arrows a presentation walks (`design/design-board-flow.ts`). */
      flows?: import("../../design/design-board-flow.js").BoardFlows;
      error?: string;
    };
  };
  /**
   * Keep a design page off the design board without deleting it (`hidden:
   * true`), or put it back. The marker is the page's manifest
   * (`hiddenFromBoard`), so it follows the page, not the board file. `path` is
   * the page's ref in chat `sessionId`; the next `getDesignBoard` takes the
   * page's tile off the board (back in the next free slot beside its folder
   * once shown). Answers `page_not_found` for a page that cannot be read.
   */
  setDesignPageBoardHidden: {
    params: { sessionId: string; path: string; hidden: boolean };
    result: { success: boolean; page?: string; error?: string };
  };
  /** Put every page kept off the design board back (`pages`: their `<chat id>/<ref>` ids). */
  showHiddenDesignPages: {
    params: { sessionId: string };
    result: { success: boolean; pages?: string[]; error?: string };
  };
  /**
   * Comment pins on an HTML chat artifact (`chat/artifact-comments.ts`), or in
   * a code session on a mockup of its workspace (`path` = its `@fs/<path>`).
   * Each pin's `anchor.selector` follows its element when the page changed;
   * a pin whose element is gone has `detached: true` (render it as unattached,
   * never at the stale position). `anchor.fingerprint` is runtime-owned.
   * `send` names the pins a Send would carry (`sendArtifactComments`; null when
   * nothing is open). `pinIds` limits `send` to those pins (a per-pin Send);
   * absent = every open pin.
   */
  listArtifactComments: {
    params: { sessionId: string; path: string; pinIds?: string[] };
    result: ArtifactCommentsResult;
  };
  /**
   * Apply pin ops on top of `baseRevision`; a stale base answers `conflict` with the current pins.
   * An `add` op on a motion page also carries `at` (seconds, the film's time the pin was placed
   * at) and `scene` (the id of the last scene at or before it); both come back on the pin and
   * ride on its chip in `sendArtifactComments`.
   */
  updateArtifactComments: {
    params: {
      sessionId: string;
      path: string;
      baseRevision: number;
      ops: unknown[];
      pinIds?: string[];
    };
    result: ArtifactCommentsResult;
  };
  /**
   * Keep: MOVE a session artifact's unit (`artifacts/<folder>`, or a loose page
   * with its assets) into the project library. The chat that made it keeps
   * working on it under the path it knew (`chats/<id>/.mokun/kept.json`), so
   * `path` is the file's new place (`library/<name>/…`) and `oldPath` the ref it
   * had; no copy stays behind and nothing is "updated" any more (`updated` is
   * always false, for clients that still read it). Listings then report the file
   * once, as a library entry (`promoted` true, `sourceSessionId` the chat,
   * `keptFrom` its old ref in that chat's listing). A rewind across the keep
   * moves it back.
   */
  promoteChatArtifact: {
    params: { sessionId: string; path: string };
    result: {
      success: boolean;
      path?: string;
      absolutePath?: string;
      oldPath?: string;
      updated?: false;
      error?: string;
    };
  };
  /**
   * Delete a project library entry (its top-level folder). It is not erased: it
   * moves into the project's recently-deleted store (`listDeletedProjectFiles`,
   * `restoreDeletedProjectFile`; `deletedId` names it there) and the keeping chat
   * forgets its redirect until a restore. The chat's checkpoint records the move,
   * so a rewind or "Restore checkpoint" brings it back as well.
   */
  removeChatLibraryEntry: {
    params: { sessionId: string; path: string };
    result: { success: boolean; deletedId?: string; error?: string };
  };
  /**
   * Merge the copies chats made before Keep moved files, for one project
   * (`projectId`, else the one this runtime serves; call it when its Files view
   * opens). A library entry whose lineage names a chat unit of the same project
   * that still exists — a folder, or a loose page (`artifacts/<page>.html`, with
   * the assets only it references; an asset another page of the chat still needs
   * stays there): byte-identical trees become one kept file (the chat's unit
   * goes to its checkpoint trash, the chat follows the entry); a pair that
   * differs stays as two and is listed in `differing` (`unit` is the chat ref
   * `artifacts/<folder>` or the page, `libraryRef` the entry). Idempotent; refuses
   * (`success: false`) while a chat of an identical pair is generating.
   */
  mergeChatLibraryCopies: {
    params: { projectId?: string } | undefined;
    result: {
      success: boolean;
      merged?: number;
      differing?: Array<{ sessionId: string; unit: string; libraryRef: string }>;
      error?: string;
    };
  };
  /**
   * Cut the link of a copied page ("Disconnect"): the page `ref` (a chat page
   * or library file of chat `sessionId`) keeps its files and loses its
   * `lineage` record and its copies-index entry, so it lists no `lineage` or
   * `lineageFacts` afterwards and its source no longer lists it in
   * `copiesNewer`. A page that is no copy answers `success: false`.
   */
  disconnectArtifactCopy: {
    params: { sessionId: string; ref: string };
    result: { success: boolean; error?: string };
  };
}
