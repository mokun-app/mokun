/**
 * One terminal tab's screen and shell: xterm.js over the user's own login shell,
 * on the runtime of the tab's project. It lives outside the view (the tab store
 * holds it), so a project or mode switch, a closed drawer or another page leave
 * the shell running; only closing the tab ends it.
 *
 * The runtime keeps one interactive PTY shell per tab (`startInspectorShellTask`),
 * so `cd`, env and jobs persist and full-screen programs work. Output is raw
 * terminal bytes pulled by long poll (`terminal-shell-link.ts`).
 */

import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import { isSamePath } from "../../domain/workspace-path.js";
import { uiText } from "../../i18n/ui-text.js";
import { fontStacks, type ThemeMode } from "../../ui/theme/tokens.js";
import { readTerminalSelection, type TerminalSelection } from "./terminal-selection.js";
import { xtermTheme } from "./terminal-theme.js";
import { attachShell, fitNowIfVisible, type ShellEnd } from "./terminal-shell-link.js";
import {
  terminalClipboardKey,
  terminalRightClick,
  terminalSkipsShell,
  type TerminalClipboardAction
} from "./terminal-keys.js";

/** The runtime's terminal lane: one interactive login shell per tab. */
export interface TerminalTaskApi {
  start(size: { cols: number; rows: number }): Promise<{ taskId: string }>;
  /** Holds up to `waitMs` for output past `offset`, or for the shell to exit. */
  read(
    taskId: string,
    offset: number,
    waitMs: number
  ): Promise<{
    status: string;
    /** Raw terminal bytes, escape sequences intact. */
    output: string;
    exitCode: number | null;
    /** Absolute offset for the next read; absent on an older runtime. */
    nextOffset?: number;
  }>;
  kill(taskId: string): Promise<void>;
  resize(taskId: string, cols: number, rows: number): Promise<void>;
  /**
   * Raw key input, no newline added; false when the shell no longer reads. `typed`: the user has
   * typed into this shell, so it holds its runtime.
   */
  write(taskId: string, input: string, typed?: boolean): Promise<boolean>;
}

/** A lane held to the runtime its shell started on; every later call goes there. */
export interface TerminalLane extends TerminalTaskApi {
  /** A shell has started on it, so it names a runtime. */
  pinned(): boolean;
}

/** A lane for the runtime that serves the project folder `root`. */
export type TerminalLaneFactory = (root: string) => TerminalLane;

export type TerminalShellPhase = "idle" | "starting" | "running" | "ended";

/** Copies the selection (and clears it), or pastes the clipboard as typed input. */
function runClipboardAction(
  term: Terminal,
  action: TerminalClipboardAction,
  pasting: () => void
): void {
  if (action === "copy") {
    const text = term.getSelection();
    if (text.length === 0) return;
    void navigator.clipboard?.writeText(text).then(() => term.clearSelection());
    return;
  }
  void navigator.clipboard?.readText().then((text) => {
    if (text.length === 0) return;
    pasting();
    term.paste(text);
  });
}

/**
 * Lines xterm keeps above the screen.
 * @provenance design
 */
const SCROLLBACK_LINES = 5_000;
/**
 * The drawer's mono size, `MokunType.monoCaption` on the Mac.
 * @provenance design
 */
const FONT_SIZE = 12;

export interface TerminalScreenOptions {
  mode: ThemeMode;
  platform: DesktopPlatform;
}

/** What a tab's shell tells its store, and asks of it. */
export interface TerminalShellHost {
  /** The phase, the folder or whether the user typed changed. */
  changed: (root: string) => void;
  /** The runtime of a shell nobody typed into went away: nothing of the user's is left. */
  abandoned: () => void;
  /** The project the window serves now; null while it serves none. */
  served: () => string | null;
}

export class TerminalShell {
  phase: TerminalShellPhase = "idle";
  private lane: TerminalLane;
  private readonly element = document.createElement("div");
  private term: Terminal | null = null;
  private fitter: FitAddon | null = null;
  private platform: DesktopPlatform = "linux";
  private unlink: (() => void) | null = null;
  /** The user has typed or pasted into the current shell. */
  private used = false;

  private readonly selectionChanged = new Set<() => void>();
  private readonly selectionMenu = new Set<(at: { x: number; y: number }) => void>();

  constructor(
    private root: string,
    private readonly laneFor: TerminalLaneFactory,
    private readonly owner: TerminalShellHost
  ) {
    this.lane = laneFor(root);
    this.element.style.cssText = "width:100%;height:100%";
  }

  private get live(): boolean {
    return this.phase === "starting" || this.phase === "running";
  }

  /** Only a shell the user works in keeps its runtime from being evicted or put to sleep. */
  get holdsRuntime(): boolean {
    return this.live && this.used;
  }

  /** Puts the screen into `host`; the first time it opens the terminal and starts the shell. */
  mount(host: HTMLElement, options: TerminalScreenOptions): void {
    this.platform = options.platform;
    host.appendChild(this.element);
    if (this.term) return;
    const term = new Terminal({
      ...(options.platform === "windows" ? { windowsPty: { backend: "conpty" as const } } : {}),
      // Windows Terminal's right click is copy / paste, not "select the word".
      rightClickSelectsWord: false,
      fontFamily: fontStacks.mono,
      fontSize: FONT_SIZE,
      cursorBlink: true,
      scrollback: SCROLLBACK_LINES,
      theme: xtermTheme(options.mode)
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(this.element);
    this.bindInput(term);
    this.term = term;
    this.fitter = fit;
    this.link(this.lane);
  }

  unmount(): void {
    this.element.remove();
  }

  setTheme(mode: ThemeMode): void {
    if (this.term) this.term.options.theme = xtermTheme(mode);
  }

  fit(): void {
    fitNowIfVisible(this.element, this.fitter);
  }

  focus(): void {
    this.term?.focus();
  }

  /** The text the user has selected on the screen; null for none. */
  selection(): TerminalSelection | null {
    return this.term ? readTerminalSelection(this.term, this.element) : null;
  }

  clearSelection(): void {
    this.term?.clearSelection();
  }

  /** The selection, or its place on the screen, may have changed. */
  onSelection(listener: () => void): () => void {
    this.selectionChanged.add(listener);
    return () => this.selectionChanged.delete(listener);
  }

  /** A right click that is not the platform's own copy and paste. */
  onSelectionMenu(listener: (at: { x: number; y: number }) => void): () => void {
    this.selectionMenu.add(listener);
    return () => this.selectionMenu.delete(listener);
  }

  /**
   * A new shell in the same screen, on the tab's own runtime. When that runtime is gone, it starts
   * in `served`, the project the window serves now; while it serves none, the tab stays ended.
   */
  newShell(served: string | null): void {
    if (!this.lane.pinned()) {
      if (!served) return;
      this.unlink?.();
      this.moveTo(served);
      this.link(this.lane);
      return;
    }
    this.unlink?.();
    this.unlink = null;
    this.link(this.lane, served);
  }

  /** Ends the shell and drops the screen. */
  dispose(): void {
    this.unlink?.();
    this.unlink = null;
    this.term?.dispose();
    this.term = null;
    this.element.remove();
  }

  private moveTo(root: string): void {
    this.root = root;
    this.lane = this.laneFor(root);
    this.owner.changed(this.root);
  }

  private setPhase(phase: TerminalShellPhase): void {
    this.phase = phase;
    this.owner.changed(this.root);
  }

  private markTyped(): void {
    if (!this.live || this.used) return;
    this.used = true;
    this.owner.changed(this.root);
  }

  private lostNote(): string {
    const served = this.owner.served();
    return uiText(
      served !== null && isSamePath(served, this.root)
        ? "inspector.terminal.lostShell"
        : "inspector.terminal.projectChanged"
    );
  }

  private link(lane: TerminalLane, fallback: string | null = null): void {
    const term = this.term;
    if (!term) return;
    let current = lane;
    let disposed = false;
    // The link reads its lane per call, so a moved tab needs no second link.
    const api: TerminalTaskApi = {
      start: async (size) => {
        try {
          return await current.start(size);
        } catch (error) {
          if (!fallback || disposed) throw error;
          this.moveTo(fallback);
          current = this.lane;
          return current.start(size);
        }
      },
      read: (taskId, offset, waitMs) => current.read(taskId, offset, waitMs),
      write: (taskId, input) => current.write(taskId, input, this.used),
      resize: (taskId, cols, rows) => current.resize(taskId, cols, rows),
      kill: (taskId) => current.kill(taskId)
    };
    const running: TerminalTaskApi = {
      ...api,
      start: async (size) => {
        const started = await api.start(size);
        if (!disposed) this.setPhase("running");
        return started;
      }
    };
    this.used = false;
    this.setPhase("starting");
    const unlink = attachShell({
      term,
      host: this.element,
      fit: this.fitter,
      api: () => running,
      lostNote: () => this.lostNote(),
      onEnded: (end: ShellEnd) => {
        // A shell lost to its runtime is killed at once: a runtime that was only unreachable
        // for a moment must not keep it.
        if (end.lost || end.gone) {
          unlink();
          this.unlink = null;
        }
        const abandoned = end.gone && !this.used;
        this.setPhase("ended");
        if (abandoned) this.owner.abandoned();
      }
    });
    this.unlink = () => {
      disposed = true;
      unlink();
    };
  }

  /**
   * Keys and pastes are read where the user makes them: `onData` also carries the terminal's own
   * answers to the shell (cursor position, device attributes), which nobody typed.
   */
  private bindInput(term: Terminal): void {
    term.onKey(() => this.markTyped());
    for (const event of ["paste", "compositionend", "input"]) {
      this.element.addEventListener(event, () => this.markTyped(), true);
    }
    const reselected = (): void => this.selectionChanged.forEach((listener) => listener());
    term.onSelectionChange(reselected);
    // Scrolling and output move the selected rows.
    term.onRender(() => {
      if (term.hasSelection()) reselected();
    });
    term.attachCustomKeyEventHandler((event) => {
      if (event.type !== "keydown") return true;
      // Not handled by xterm: the app's window shortcut handler toggles the panel.
      if (terminalSkipsShell(event, this.platform)) return false;
      const action = terminalClipboardKey(event, this.platform, term.hasSelection());
      if (action === null) return true;
      event.preventDefault();
      runClipboardAction(term, action, () => this.markTyped());
      return false;
    });
    this.element.addEventListener("contextmenu", (event) => {
      if (this.platform !== "windows") {
        if (!term.hasSelection()) return;
        event.preventDefault();
        this.selectionMenu.forEach((listener) => listener({ x: event.clientX, y: event.clientY }));
        return;
      }
      event.preventDefault();
      runClipboardAction(term, terminalRightClick(term.hasSelection()), () => this.markTyped());
    });
  }
}
