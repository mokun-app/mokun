/**
 * What the browser pane needs from the runtime (session-scoped workbench
 * IPC, built in `app/workbench-actions.ts`). The pane never talks to IPC
 * directly, so tests drive it with a fake port.
 */

import type {
  BrowserCookieAnswer,
  BrowserCookieParams
} from "../../domain/browser-cookie-import.js";
import type {
  BrowserLaunchpadView,
  RecentPagesAnswer,
  StartScriptAnswer
} from "../../domain/browser-launchpad.js";
import type { CompareOutcome } from "../../domain/compare-app.js";
import type { BrowserDevtoolsAnswer, DevtoolsList } from "../../domain/browser-devtools.js";
import type { PointRect } from "../../domain/browser-pane-pointer.js";
import type {
  BrowserPaneUserInput,
  BrowserWorkflowSummaryView,
  BrowserSaveFlowAnswer
} from "../../domain/browser-pane.js";

/** What the user may show the page as; `resetEmulation` is the pane's own size. */
export type BrowserDeviceAction = "showPhone" | "showTablet" | "showDesktop" | "resetEmulation";

export type BrowserNavigateParams =
  | { url: string }
  | {
      action:
        | "back"
        | "forward"
        | "reload"
        | "close"
        | "proceedUnsafe"
        | "dismissWarning"
        | BrowserDeviceAction;
    }
  | { action: "newTab"; url?: string }
  | { action: "selectTab" | "closeTab"; tabId: string };

export interface BrowserPanePort {
  navigate: (
    params: BrowserNavigateParams
  ) => Promise<{ ok: true } | { ok: false; reason: string }>;
  /** One user input; a copy / cut answers with the page's selection in `text`. */
  input: (event: BrowserPaneUserInput) => Promise<{ text?: string }>;
  /** Page-area CSS size (+ backing scale, capped at 2). */
  resize: (width: number, height: number, deviceScaleFactor: number) => Promise<void>;
  /** Element picker on / off (`browserPanePick` start / cancel). */
  setPicking: (picking: boolean) => Promise<{ ok: true } | { ok: false; reason: string }>;
  /**
   * Pick the element at a viewport point; the runtime admits it as a composer
   * attachment and answers like `attach` (raw result, read by the composer).
   */
  pickElement: (x: number, y: number) => Promise<unknown>;
  /**
   * Raw body of the frame long poll (decoded by `readBrowserFrame`): answers
   * on the next frame or after `waitMs` without one; null on failure.
   */
  readFrame: (afterSeq: number, waitMs: number) => Promise<ArrayBuffer | null>;
  /** The user's answer to the page prompt the pane shows (`browserPanePrompt`). */
  answerPrompt: (params: {
    id: string;
    accept: boolean;
    value?: string;
    index?: number;
    /** `auth` sign-in; sent once, never kept. */
    username?: string;
    password?: string;
  }) => Promise<{ ok: true } | { ok: false; reason: string }>;
  /** A file chooser: the native picker runs and answers the prompt itself. */
  chooseUploadFiles: (
    promptId: string,
    multiple: boolean
  ) => Promise<{ ok: true } | { ok: false; reason: string }>;
  /** Stop the page load of the active tab (`browserPaneStop`). */
  stopLoading: () => Promise<{ ok: true } | { ok: false; reason: string }>;
  /** Find text in the page; `current` counts from 1, 0 = no hit. */
  findInPage: (
    query: string,
    direction: "next" | "previous" | "clear"
  ) => Promise<{ count: number; current: number }>;
  /** Zoom the active tab to a factor (0.5 to 3); answers the zoom the runtime applied. */
  setZoom: (level: number) => Promise<{ ok: true; zoom: number } | { ok: false; reason: string }>;
  /** Address-bar suggestions for what is typed (history and open tabs). */
  suggest: (query: string) => Promise<BrowserSuggestionView[]>;
  /** Mark a page region; the runtime admits the reference and the cropped image like an element pick (raw result). */
  pickRegion: (area: PointRect) => Promise<unknown>;
  /** The DevTools drawer's log of a tab (`browserPaneDevtools`); pass the last cursor back. */
  devtools: (params: { tabId?: string; cursor?: string }) => Promise<BrowserDevtoolsAnswer>;
  /** One console / network row as a composer attachment (`browserPanePick` `row`; raw result like an element pick). */
  pickRow: (params: { list: DevtoolsList; seq: number; tabId?: string }) => Promise<unknown>;
  /** The chat's own cancel (stops the running agent: the take-over path). */
  stopAgent: () => Promise<void>;
  /** The user takes the page from the agent ("Selbst steuern") or hands it back (`browserPaneDrive`). */
  drive: (action: "take" | "release") => Promise<{ ok: true } | { ok: false; reason: string }>;
  /** Open a downloaded file, or show it in its folder, through the native opener. */
  openDownload: (
    path: string,
    reveal: boolean
  ) => Promise<{ ok: true } | { ok: false; reason: string }>;
  /** Open a page in the user's own browser (a passkey the pane cannot use). */
  openExternally: (url: string) => void;
  /** Sign-ins from the user's own browsers (`browserPaneCookies`), decoded. */
  cookies: (params: BrowserCookieParams) => Promise<BrowserCookieAnswer>;
  /** Saved workflows of this chat (`.mokun/workflows/`, `browserPaneWorkflows`). */
  listWorkflows: () => Promise<BrowserWorkflowSummaryView[]>;
  /** Replay a saved workflow on the pane (`browserPaneRunWorkflow`). */
  runWorkflow: (name: string) => Promise<{ ok: true } | { ok: false; reason: string }>;
  /** Store the browser calls behind a finished step card as one Ablauf (`browserPaneSaveWorkflow`). */
  saveWorkflow: (
    stepIds: readonly string[],
    name: string,
    replace?: boolean
  ) => Promise<BrowserSaveFlowAnswer>;
  /** Start / stop recording the pane's steps into a workflow (`browserPaneRecord`). */
  recordWorkflow: (
    action: "start" | "stop",
    name?: string
  ) => Promise<{ ok: true } | { ok: false; reason: string }>;
  /** The start page (`browserPaneLaunchpad`; probes the OS, so ask on open / focus only); null on failure. */
  launchpad: () => Promise<BrowserLaunchpadView | null>;
  /** Start a project script as a background task of this chat (`browserPaneStartScript`). */
  startScript: (name: string) => Promise<StartScriptAnswer>;
  /** The project's recent pages (`browserPaneRecentPages`); null on failure. */
  recentPages: (params?: {
    limit?: number;
    add?: Array<{ url: string; title?: string }>;
  }) => Promise<RecentPagesAnswer | null>;
  /** Run the chat's task behind a failed dev address again (`browserPaneRestartTask`). */
  restartTask: (taskId: string) => Promise<{ ok: true } | { ok: false; reason: string }>;
  /** The kept "before" of the active page against the page now (`browserPaneCompareBefore`); never rejects. */
  compareBefore: () => Promise<CompareOutcome>;
  /** Is `url` a page of one of this chat's dev servers (`browserPaneDevOrigins`); false on failure. */
  isDevOrigin: (url: string) => Promise<boolean>;
}

export interface BrowserSuggestionView {
  url: string;
  title: string;
}
