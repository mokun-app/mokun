/**
 * Which new writes of the shown page need a load (Swift `DesignPreviewHost+Commands`): a load throws
 * the page's own state away (the text being typed, the screen a prototype is on), so a write this
 * client made and the frame's document already shows is only recorded. The rules such a write saved
 * are kept here and shown until a load brings the file.
 */

export interface FrameWrite {
  /** The write time the change was made against. */
  based?: number | undefined;
  /** The write time it left. */
  result?: number | undefined;
  /** The saved rules of the page after it; null: the write has none. */
  css: string | null;
  /** The frame's document shows the change by itself. */
  drawn: boolean;
}

export interface DesignFrameWrites {
  /** A load of the page `key` (`<session>/<ref>`) at `modifiedAt` started. */
  opened: (key: string, modifiedAt: number | undefined) => void;
  /** The loaded page answered. */
  ready: () => void;
  note: (key: string, write: FrameWrite) => void;
  /** True when our own writes alone lead from the shown file to `modifiedAt`; it then counts as shown. */
  takes: (key: string, modifiedAt: number | undefined) => boolean;
  /** The write time of the file the frame's document shows. */
  shownAt: (key: string) => number | undefined;
  savedCss: () => string | null;
}

/** The same file time, as the listing and a write's answer report it, in milliseconds. */
const SAME_TIME_MS = 1;

export function createFrameWrites(): DesignFrameWrites {
  let page: string | null = null;
  let shown: number | undefined;
  let loaded = false;
  let css: string | null = null;
  let own: Array<{ based: number; result: number }> = [];
  return {
    opened: (key, modifiedAt) => {
      page = key;
      shown = modifiedAt;
      loaded = false;
      css = null;
      own = [];
    },
    ready: () => {
      loaded = true;
    },
    note: (key, write) => {
      if (key !== page) return;
      if (write.css !== null) css = write.css;
      const { based, result, drawn } = write;
      if (drawn && loaded && based !== undefined && result !== undefined) {
        own.push({ based, result });
      }
    },
    takes: (key, modifiedAt) => {
      if (key !== page || !loaded || shown === undefined || modifiedAt === undefined) return false;
      let reached = shown;
      for (const write of own) {
        if (write.based <= reached + SAME_TIME_MS) reached = Math.max(reached, write.result);
      }
      if (Math.abs(reached - modifiedAt) >= SAME_TIME_MS) return false;
      shown = modifiedAt;
      own = own.filter((write) => write.result > modifiedAt);
      return true;
    },
    shownAt: (key) => (key === page ? shown : undefined),
    savedCss: () => css
  };
}
