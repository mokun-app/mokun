import type { FakeCamera } from "./fake-camera.js";
import type { ImageAttachment } from "../../image/types.js";
import type { BrowserContext } from "playwright";
import type {
  BrowserVerifyClick,
  BrowserVerifyEvaluate,
  BrowserVerifyFill,
  BrowserVerifyKeyboardAction,
  VerifyColorScheme,
  VerifyDevice
} from "./types.js";

/** Shared browser-pane state a verify run may start from (`storage_state: "session"`). */
export interface PaneVerifyState {
  /** Playwright storageState JSON (cookies + origins) from the pane's sealed snapshot. */
  storageStateJson?: string;
  /** The pane jar's freshest cookies, applied read-only after context creation. */
  applyState?: (context: BrowserContext) => Promise<void>;
}

export interface WorkspaceBrowserVerifyOptions {
  workspaceRoot: string;
  /** Granted folders a page may be served from by absolute `htmlPath` (project library, working folder). */
  grantRoots?: readonly string[];
  url?: string;
  htmlPath?: string;
  noConsoleErrors?: boolean;
  evaluate?: BrowserVerifyEvaluate[];
  /** Soft seed expressions before load asserts (empty initial states). */
  seedEvaluate?: BrowserVerifyEvaluate[];
  clicks?: BrowserVerifyClick[];
  fills?: BrowserVerifyFill[];
  keyboard?: BrowserVerifyKeyboardAction[];
  postClickEvaluate?: BrowserVerifyEvaluate[];
  waitAfterLoadMs?: number;
  timeoutMs?: number;
  /** Device view the page loads at (phone / tablet / desktop presets). */
  device?: VerifyDevice;
  /** Load the page with this `prefers-color-scheme`. */
  colorScheme?: VerifyColorScheme;
  /**
   * A second page (http(s) address, or a page path) loaded at the same device size; the report
   * lists where its colors, type, spacing and radii differ from the page under test.
   */
  compareTo?: string;
  /** The camera the page finds (`prepareFakeCamera`); absent = none. */
  camera?: FakeCamera;
  /** A deck page opens at this slide (1-based); its screenshot is then the page as it stands, not the contact sheets. */
  slide?: number;
  /** Explicit screenshot request (also implied by mode:inspect). */
  screenshot?: boolean;
  /** Compact a11y/DOM snapshot (default on for mode:inspect). */
  snapshot?: boolean;
  /** verify = evidence defaults; inspect = screenshot+snapshot, no recipe merge. */
  mode?: "verify" | "inspect";
  /** When true (default for verify+static HTML), merge thin structural recipe if shallow. */
  autoBehavioralRecipe?: boolean;
  sessionId?: string;
  attachImageFromPath?: (sessionId: string, sourcePath: string) => Promise<ImageAttachment>;
  /** When false, keep the screenshot on disk and do not attach it for a blind model. */
  visionAvailable?: boolean;
  /** The browser pane's shared session state (absent = a blank profile). */
  paneState?: PaneVerifyState;
}
