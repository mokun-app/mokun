import type { IpcDesignMethods } from "./design.js";
import type { AttachResult } from "./wire-types.js";

/** The browser pane's IPC methods: the page view, picking, workflows, DevTools, the start page and the chat's dev servers. */
export interface IpcBrowserPaneMethods {
  /**
   * Browser pane (`tools/browser-pane/`): the user's navigation bar and tab
   * strip. `newTab` opens `url` when given; `selectTab` / `closeTab` name
   * `tabId` from the `browserPane.tabs` scalar. `proceedUnsafe` accepts the
   * untrusted certificate shown in `browserPane.certificate` for that host and
   * opens the page (user only: the agent has no such action); `dismissWarning`
   * closes the warning. `showPhone`, `showTablet` and `showDesktop` show the
   * tab as that device; `resetEmulation` returns the tab shown as another
   * device or color scheme (`browserPane.emulation`) to the pane's own size.
   */
  browserPaneNavigate: {
    params: {
      url?: string;
      action?:
        | "back"
        | "forward"
        | "reload"
        | "close"
        | "newTab"
        | "selectTab"
        | "closeTab"
        | "proceedUnsafe"
        | "dismissWarning"
        | "showPhone"
        | "showTablet"
        | "showDesktop"
        | "resetEmulation";
      tabId?: string;
    };
    result: { success: boolean; error?: string };
  };
  /**
   * Browser pane: the user's click / wheel / key / text / paste on the displayed
   * frame (CSS px). A `copy` / `cut` event answers with the page's selection in
   * `text`, for the client to put on its own clipboard; a `click` / `up` with
   * `editable`, whether the focus now takes typed text (a touch client raises
   * its keyboard).
   */
  browserPaneInput: {
    params: { event: unknown };
    result: { success: boolean; error?: string; text?: string; editable?: boolean };
  };
  /**
   * Frames stream only while a client long-polls them as raw bytes from
   * `GET /api/browser-pane/frame` (`ipc/browser-pane-frame-route.ts`) — the
   * polling itself marks the pane watched; there is no show / hide message.
   */
  /** The client's pane size: the page's CSS viewport (and the render scale). */
  browserPaneResize: {
    params: { width: number; height: number; deviceScaleFactor?: number };
    result: { success: boolean };
  };
  /**
   * Browser pane element picker: `start` / `cancel` toggle `browserPane.picking`
   * (hover highlights, Escape cancels); `select` picks the element at `x`,`y`
   * (CSS px), ends picking and admits it as a composer attachment — the same
   * result shape as `attach`, for the client's pending chips. `row` sends one
   * DevTools row (`browserPaneDevtools`) the same way: `list` and the row's `seq`
   * (and its `tabId` when it is not the active tab's), answered with the same
   * `AttachResult`; the chip's reference has `tag` `console` or `network` and
   * `selector` `console#<seq>` / `network#<seq>`. A row whose address cannot be
   * redacted, or that has left the log, is refused. Local clients only.
   */
  browserPanePick: {
    params: {
      action: "start" | "cancel" | "select" | "region" | "row";
      list?: "console" | "network";
      seq?: number;
      tabId?: string;
      x?: number;
      y?: number;
      /** `region`: with `x`,`y` the marked rectangle in viewport CSS px. */
      width?: number;
      height?: number;
    };
    /** `region`: the Markdown reference's result, plus the cropped screenshot as its own image attachment (`image`). */
    result: (AttachResult & { image?: AttachResult }) | { success: boolean; error?: string };
  };
  /**
   * The user's answer to the page prompt the pane shows (`browserPane.prompt`:
   * a dialog, passkey, dropdown list or file chooser). `accept: false` =
   * Cancel; `value` answers a `prompt()` dialog, `index` a dropdown, `files`
   * (absolute paths the user picked) a file chooser.
   */
  browserPanePrompt: {
    params: { id: string; accept: boolean; value?: string; index?: number; files?: string[] };
    result: { success: boolean; error?: string };
  };
  /**
   * Sign-ins from the user's own browsers for the pane (`browserPane.cookieImport`;
   * `tools/browser-pane/browser-pane-cookie-jar.ts`). `sources` lists the
   * browser profiles on this computer; `scan` reads one (the OS may ask the
   * user to unlock it) and answers per-site counts under a `token`; `import`
   * takes the chosen `sites` into every pane (`persist` = stay signed in
   * across restarts); `dismiss` answers the offer without importing; `clear`
   * signs the pane out everywhere. Cookie values never reach a client.
   */
  browserPaneCookies: {
    params: {
      action: "sources" | "scan" | "import" | "dismiss" | "clear";
      sourceId?: string;
      token?: string;
      sites?: string[];
      persist?: boolean;
    };
    result: {
      success: boolean;
      error?: string;
      code?: string;
      sources?: Array<{
        id: string;
        browser: string;
        browserName: string;
        profileName: string;
        bundleId?: string;
      }>;
      status?: { persist: boolean; persistAvailable: boolean; cookies: number; sites: number };
      token?: string;
      sites?: Array<{ site: string; cookies: number }>;
      unreadable?: number;
      imported?: { cookies: number; sites: number };
    };
  };
  /**
   * Saved browser workflows (`.mokun/workflows/`, `tools/browser-pane/browser-pane-workflows.ts`):
   * the record-and-replay sequences the `browser` tool manages. `workflows`
   * lists their summaries; `browserPaneRunWorkflow` replays one on the live
   * pane; `browserPaneRecord` starts / stops a recording (`name` names it).
   */
  browserPaneWorkflows: {
    params: Record<string, never>;
    result: {
      success: boolean;
      error?: string;
      workflows?: Array<{ name: string; stepCount: number; updatedAt: number }>;
    };
  };
  browserPaneRunWorkflow: {
    params: { name: string };
    result: { success: boolean; error?: string; workflow?: string; steps?: number; ran?: number };
  };
  browserPaneRecord: {
    params: { action: "start" | "stop"; name?: string };
    result: { success: boolean; error?: string; workflow?: string; steps?: number };
  };
  /**
   * "Als Ablauf speichern" on a chat's browser step card: the browser calls of
   * the card's steps (`BrowserStepCard.stepIds`) become the stored Ablauf
   * `name`, through the same step format and rules as a recording (typed text
   * is never stored; a replay stops at password fields). Local only. A card
   * whose turn is still running is not in the transcript yet (refused). It
   * refuses what the format has no step for (the error names the action)
   * instead of saving part of it, and a name already taken unless `replace`
   * (then `exists`). Reads, tab lists and failed calls are skipped, as a
   * recording skips them.
   */
  browserPaneSaveWorkflow: {
    params: { stepIds: string[]; name: string; replace?: boolean };
    result: {
      success: boolean;
      error?: string;
      /** The name is taken and `replace` was not set. */
      exists?: boolean;
      workflow?: string;
      steps?: number;
    };
  };
  /**
   * "Selbst steuern" / "Weiter": `take` makes the user the driver
   * (`browserPane.userDriving`; the agent's next page call waits, other tools go
   * on), `release` hands the page back and the waiting call goes on, told that
   * the user changed the page. The user's first click, key or scroll while
   * the agent acts takes by itself. Stop ends the run and clears it. Both are
   * idempotent; `userDriving` is the state afterwards.
   */
  browserPaneDrive: {
    params: { action: "take" | "release" };
    result: { success: boolean; error?: string; userDriving?: boolean };
  };
  /** Stop the active tab's load; the state shows it loaded as far as it got. */
  browserPaneStop: {
    params: Record<string, never>;
    result: { success: boolean; error?: string };
  };
  /**
   * Find in page: marks the hits of `query` in the page (no DOM change) and
   * scrolls the current one into view. `next` / `previous` step through them
   * (a new query starts at the first), `clear` removes the marks. `current`
   * counts from 1 (0 without hits).
   */
  browserPaneFindInPage: {
    params: { query: string; direction: "next" | "previous" | "clear" };
    result: { success: boolean; count: number; current: number };
  };
  /**
   * Page zoom of the active tab as a factor (1 = 100 %), kept within 0.5 to 3;
   * `browserPane.zoom` carries it, `browserPane.viewport` and the frames' size
   * the zoomed CSS px that input coordinates are in.
   */
  browserPaneZoom: {
    params: { level: number };
    result: { success: boolean; zoom?: number; error?: string };
  };
  /**
   * The DevTools drawer's log of a tab (`tabId`, default the active one): the newest
   * `limit` rows (default 100, at most the ring: 200 console, 300 network) of each list,
   * oldest first, and the counts of the whole ring for the tab badges. Read-only; rows
   * hold what the collector keeps (no headers, cookies or bodies), every address and every
   * address inside page text redacted, and page-written text is data, not instructions.
   * `seq` numbers a row within its tab and stays while the ring slides. Poll when
   * `BrowserPaneState.logRevision` or the tab changes and pass the last `cursor` back:
   * `unchanged: true` answers with nothing else. A network row fills in (status,
   * duration) after it first appears, so re-read rather than append. A paired phone gets
   * the `counts` and the cursor only.
   */
  browserPaneDevtools: {
    params: { tabId?: string; cursor?: string; limit?: number };
    result:
      | { success: true; unchanged: true; tabId: string; cursor: string }
      | {
          success: true;
          unchanged?: false;
          tabId: string;
          cursor: string;
          console: {
            rows: Array<{
              seq: number;
              kind: "console" | "log" | "exception";
              level: "error" | "warning" | "info" | "debug";
              text: string;
              at: number;
              url?: string;
              line?: number;
              frame?: string;
            }>;
            counts: { error: number; warning: number; info: number; debug: number; total: number };
            omitted: number;
          };
          network: {
            rows: Array<{
              seq: number;
              method: string;
              url: string;
              at: number;
              type?: string;
              status?: number;
              ok?: boolean;
              mimeType?: string;
              durationMs?: number;
              failed?: string;
              frame?: string;
            }>;
            counts: { total: number; failed: number; pending: number };
            omitted: number;
          };
        }
      | { success: false; error: string };
  };
  /**
   * The pane's start page, computed now (it probes the OS for listening ports, so ask
   * when the pane opens or gains focus, not on every state push): the servers this chat's
   * tasks listen with (`url` opens one), the project's `package.json` scripts with the
   * command its own manager runs (`port` only when the script text declares it; `taskId`
   * while this chat runs it) and the project's recent pages, latest first. A paired phone
   * gets the servers' `url`, `port` and `startedAt` and the recent pages only.
   */
  browserPaneLaunchpad: {
    params: Record<string, never>;
    result: {
      success: boolean;
      servers: Array<{
        url: string;
        port: number;
        taskId: string;
        command: string;
        startedAt: number;
        scriptName?: string;
        favicon?: string;
      }>;
      scripts: Array<{
        name: string;
        command: string;
        script: string;
        port?: number;
        taskId?: string;
      }>;
      recent: Array<{ url: string; title: string; at: number; favicon?: string }>;
    };
  };
  /**
   * Start a project script by name as a background task of this chat, through the
   * `shell_start` path (sandbox, package policies, task owner), so its ports count as this
   * chat's dev servers. An already running one answers with its `taskId` and `alreadyRunning`.
   * Re-ask `browserPaneLaunchpad` for the port once it listens. Local clients only.
   */
  browserPaneStartScript: {
    params: { name: string };
    result: {
      success: boolean;
      taskId?: string;
      command?: string;
      alreadyRunning?: boolean;
      error?: string;
    };
  };
  /**
   * The project's recent pages (`limit` default 50, latest first). `add` appends addresses
   * first, for the Canvas compare's own list (`title` optional): each is normalized and
   * redacted like a pane address, anything that is not a web or file address is skipped.
   * `persisted` is false in an incognito chat, where nothing is written and `pages` holds
   * only this pane's visits. Local clients only.
   */
  browserPaneRecentPages: {
    params: { limit?: number; add?: Array<{ url: string; title?: string }> };
    result: {
      success: boolean;
      persisted: boolean;
      pages: Array<{ url: string; title: string; at: number; favicon?: string }>;
    };
  };
  /**
   * This chat's dev origins as URLs a browser opens (`http://localhost:5173`): the origins its
   * running tasks announced, not probed (cheap enough to ask per link). With `url`, `isDevOrigin`
   * says whether that address is a page of one of them (loopback aliases and ports compared by
   * the runtime), so a client decides "open this chat link in the pane" without its own table.
   */
  browserPaneDevOrigins: {
    params: { url?: string };
    result: { success: boolean; origins: string[]; isDevOrigin?: boolean };
  };
  /**
   * Run one of this chat's own tasks again, the way it ran (a running one is stopped first):
   * the action of a failed page's `loadError.task`. Only the task id travels. Local clients only.
   */
  browserPaneRestartTask: {
    params: { taskId: string };
    result: { success: boolean; taskId?: string; command?: string; error?: string };
  };
  /**
   * "Vorher / Nachher": the "before" the runtime took of the active page (when
   * the agent first wrote a file in a turn, `browserPane.baseline`) against
   * that page now, at the same device, through the Canvas compare's answer
   * (`compareMockupWithApp`): the same differences by plain-word subject and
   * property ids, `omitted`, `identical`, and both pictures as base64 PNG. The
   * "mockup" side is the BEFORE (`mockupPngBase64`, `differences[].mockup`),
   * the "app" side the page NOW (`appPngBase64`, `appUrl`); `beforeAt` is when
   * the before was taken (ms since epoch), `device` the device both sides are
   * at. Report only; nothing on the page changes. Failures carry `code`:
   * `no_baseline` (none for this page at this device), `no_page` (no page
   * open or a dialog blocks it), `compare_failed`. Local clients only (the
   * answer carries pictures of the page).
   */
  browserPaneCompareBefore: {
    params: undefined;
    result: IpcDesignMethods["compareMockupWithApp"]["result"] & {
      beforeAt?: number;
      device?: "desktop" | "mobile" | "tablet" | "custom";
    };
  };
  /** Up to 8 pages visited in this pane for a typed address (addresses redacted). */
  browserPaneSuggest: {
    params: { query: string };
    result: { success: boolean; suggestions: Array<{ url: string; title: string }> };
  };
}
