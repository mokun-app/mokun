export interface IpcCanvasMethods {
  // Whiteboard canvas. One
  // editor core (packages/runtime/src/whiteboard-editor) runs in every client;
  // these methods are its host side.
  /**
   * The saved board and its revision (sha256 of the spec file). `ifRevisionNot`
   * turns a poll into `{unchanged:true}` when nothing changed. A path that is
   * not a whiteboard returns `{success:false, notWhiteboard:true}`.
   */
  loadWhiteboard: {
    params: { path: string; sessionId?: string; ifRevisionNot?: string };
    result: {
      success: boolean;
      spec?: unknown;
      revision?: string;
      unchanged?: boolean;
      notWhiteboard?: boolean;
      error?: string;
    };
  };
  /**
   * The Mac canvas page: the board file (static board + spec + editor bundle)
   * built from the saved spec, with the revision the editor starts from.
   */
  renderWhiteboardEditor: {
    params: { path: string; sessionId?: string };
    result: {
      success: boolean;
      html?: string;
      revision?: string;
      notWhiteboard?: boolean;
      error?: string;
    };
  };
  /**
   * Save the canvas spec through the ONE runtime save site (`saveWhiteboardContent`):
   * resolves the chat deliverable scope, checkpoints both paths, versions both
   * files, and writes the manifest pointer. Clients never write the file.
   * The canvas spec is the whole document and replaces the saved one when
   * `baseRevision` (sha256 of the spec file it loaded) is still current;
   * otherwise the result is `{success:false, conflict:true, revision, spec}`
   * and the editor merges before saving again. Success returns `revision`.
   */
  saveWhiteboard: {
    params: { path?: string; spec: unknown; sessionId?: string; baseRevision?: string };
    result: unknown;
  };
  /**
   * Write an export next to the board (`<board folder>/exports/<name>`): PNG /
   * PDF / JSON bytes from the editor, or `format:"html"` to build the editable
   * board file here (clients without the bundle text, e.g. Tauri).
   */
  exportWhiteboard: {
    params: {
      path: string;
      sessionId?: string;
      name?: string;
      data?: string;
      encoding?: "base64" | "utf8";
      format?: "html";
      spec?: unknown;
    };
    result: { success: boolean; path?: string; absolutePath?: string; error?: string };
  };
}
