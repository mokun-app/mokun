/** Design folders, and a page or repo crossing between chat, code and Design. */

export interface IpcDesignFolderMethods {
  /**
   * Design folders (UI: "Project") group designs and own what they share: a
   * design system copied into every member that did not pick its own, and
   * read-only sources every member reads. Not session-scoped. `designSystem`
   * is a pack or library id; `null` on update clears it (members keep their
   * copies).
   */
  createDesignFolder: {
    params: { name: string; icon?: string; color?: string; designSystem?: string };
    result: { success: boolean; folder?: unknown; error?: string };
  };
  updateDesignFolder: {
    params: {
      id: string;
      name?: string;
      icon?: string | null;
      color?: string | null;
      pinned?: boolean;
      designSystem?: string | null;
    };
    result: { success: boolean; folder?: unknown; error?: string };
  };
  /** Members become loose designs (nothing of theirs is deleted); the folder's directory goes. */
  deleteDesignFolder: {
    params: { id: string };
    result: { success: boolean; error?: string };
  };
  /** `folderId: null` makes the design loose; joining copies the folder's system unless the design has its own. */
  moveDesignToFolder: {
    params: { id: string; folderId: string | null };
    result: { success: boolean; error?: string };
  };
  /**
   * Hand a design to a chat project: a copy of the design's newest pages and
   * its design system in the target's `library/<design name>/`, with the
   * design as provenance (`ChatFileEntry.lineage`, with `handedOffFrom`
   * derived from it) — never a live link;
   * handing off again replaces the copy. The target must be a chat project
   * that is not a design. `path` is `library/<name>` in the target project;
   * `openRef` is the copy's first page (`library/<name>/pages/<folder>/<file>`,
   * a ref every chat of that project resolves) — what a client opens in the Canvas.
   * A typed failure: `project_not_found`, `invalid_params` (the target is a
   * design or the design itself), `no_pages`, `save_failed`.
   */
  handOffDesignToChatProject: {
    params: { id: string; targetProjectId: string };
    result: {
      success: boolean;
      path?: string;
      absolutePath?: string;
      openRef?: string;
      error?: string;
      code?: string;
    };
  };
  /**
   * "Open in Design": a new design seeded with the HTML page `ref`
   * (`artifacts/…`) of chat `sessionId` (focus-level, not envelope-scoped).
   * The page is copied into the design's first chat. A `brief` is that chat's
   * first message, delivered like a created design's; without one nothing is
   * sent and the model learns of the page from the design's summary line
   * (`design.origin`). The design starts with the `folderId` folder's system
   * and records `design.origin` (the lineage source: `kind` "chat", `projectId`,
   * `sessionId`, `ref`, `title`) for the hand-off target; the copied folder
   * carries the lineage and the page's open comment pins. `name` defaults to
   * the page's title. A PowerPoint file (`.pptx` under `artifacts/`) is
   * converted to a deck page (`design-office-deck.ts`: one section per shown
   * slide, speaker notes in `[data-notes]`, pictures in `media/`) in a design
   * of output type `deck`; a file that cannot be converted is the typed
   * failure `presentation_not_opened`. A design that already came from the same page
   * (`design.origin.ref`) is answered as `existingDesignId` (with its
   * `project`) and nothing is made, unless `duplicate` is true. A typed
   * failure: `project_not_found`, `page_not_found`, `invalid_params`,
   * `save_failed`.
   */
  openInDesign: {
    params: {
      sessionId: string;
      ref: string;
      folderId?: string;
      name?: string;
      brief?: string;
      duplicate?: boolean;
    };
    result: {
      success: boolean;
      project?: unknown;
      existingDesignId?: string;
      error?: string;
      code?: string;
    };
  };
  /**
   * "Open in Design" from a code workspace (`design-to-chat.ts` `openRepoInDesign`):
   * a new design with the runtime's own workspace attached read-only (a live
   * link that is never written to), the workspace's design system copied in
   * when it has one (root `DESIGN.md` with `design-system/` beside it, else the
   * newest `.mokun/design-handoff/*`), and, with `seedPage` (an HTML page or a
   * `.pptx` inside the workspace, `/`-separated; a PowerPoint file becomes a deck
   * page as for `openInDesign`), that page copied into the design's
   * first chat; nothing is sent on its own, as for `openInDesign` without a `brief`.
   * `outputType` defaults to `auto` (`deck` for a PowerPoint file); `name` to the page's title, else the
   * workspace folder's name; `folderId` puts the design in that Design
   * project. A design already started from the same workspace page (or from
   * the workspace without a page: `design.origin` of kind "workspace", `path`
   * and `ref` = the page) is answered as
   * `existingDesignId` and nothing is made, unless `duplicate` is true. Answered by the runtime serving the workspace
   * (the Code tab's), which writes the shared project store; the client then
   * opens `project` in the Design tab, whose runtime reads it from there.
   * A typed failure: `invalid_params` (unknown outputType), `code_folder_*`
   * (the runtime does not serve a code folder), `page_not_found`,
   * `save_failed`, or the system import's size refusals.
   */
  openRepoInDesign: {
    params: {
      seedPage?: string;
      outputType?: string;
      name?: string;
      folderId?: string;
      duplicate?: boolean;
    };
    result: {
      success: boolean;
      project?: unknown;
      existingDesignId?: string;
      error?: string;
      code?: string;
    };
  };
  attachDesignFolderReadOnlyPath: {
    params: { id: string; path: string; label?: string };
    result: { success: boolean; path?: string; error?: string };
  };
}
