/** The design pack and the design-system library: catalog, import, set up, rename and remove. */

import type { DesignPackCatalog } from "../../design/design-pack.js";
import type { DesignResultCode } from "./wire-types.js";

export interface IpcDesignSystemMethods {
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
   * A design-system project's result into the library: the folder of the
   * named page (its `DESIGN.md` + specimen) through the design-system importer.
   */
  addDesignSystemToLibrary: {
    params: { ref: string };
    result: { success: boolean; id?: string; title?: string; error?: string };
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
