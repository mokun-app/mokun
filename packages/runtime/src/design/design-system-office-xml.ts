/**
 * The small OOXML reading pieces the PowerPoint importer's passes share
 * (`design-system-office-usage.ts` census, `design-system-office-icons.ts`):
 * a part is read as a stream of tags, where the path of open elements decides
 * what an attribute means, and a group's `ext / chExt` scales what it holds.
 */

export const TAG = /<(\/?)([A-Za-z][\w:.-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;

export const attrOf = (attrs: string, name: string): string | undefined =>
  new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1];

export const numAttr = (attrs: string, name: string): number | null => {
  const value = Number(attrOf(attrs, name));
  return attrOf(attrs, name) !== undefined && Number.isFinite(value) ? value : null;
};

/** The last `count` open elements as a path (`p:grpSp/p:grpSpPr/a:xfrm`). */
export const tail = (path: readonly string[], count: number): string =>
  path.slice(-count).join("/");

export interface TagHandlers {
  /** An element opens; `path` holds its ancestors (not yet itself). */
  open(name: string, attrs: string): void;
  /** An element closes; `path` does not hold it. */
  close(name: string): void;
}

/**
 * Walks the tags of `xml`, keeping `path` as the open elements. The Fallback
 * branch of an `AlternateContent` repeats its Choice branch and is skipped.
 */
export function walkTags(xml: string, path: string[], on: TagHandlers): void {
  let skipping = 0;
  for (const [, closing, name, rest] of xml.matchAll(TAG)) {
    const selfClosing = rest!.endsWith("/");
    const attrs = selfClosing ? rest!.slice(0, -1) : rest!;
    if (skipping > 0) {
      skipping += closing ? -1 : selfClosing ? 0 : 1;
      continue;
    }
    if (name === "mc:Fallback" && !closing) {
      skipping = selfClosing ? 0 : 1;
      continue;
    }
    if (closing) {
      path.pop();
      on.close(name!);
      continue;
    }
    on.open(name!, attrs);
    path.push(name!);
    if (selfClosing) {
      path.pop();
      on.close(name!);
    }
  }
}

interface Group {
  sx: number;
  sy: number;
  ext: { cx: number; cy: number } | null;
}

/** The scale every enclosing group (`ext / chExt`) applies to what it holds. */
export class GroupScales {
  private readonly groups: Group[] = [];

  enter(): void {
    this.groups.push({ sx: 1, sy: 1, ext: null });
  }

  leave(): void {
    this.groups.pop();
  }

  /** An `a:ext` / `a:chExt` of the open group's `grpSpPr/xfrm`. */
  extent(name: string, cx: number, cy: number): void {
    const group = this.groups[this.groups.length - 1];
    if (!group) return;
    if (name === "a:ext") group.ext = { cx, cy };
    else if (group.ext) {
      group.sx = cx > 0 ? group.ext.cx / cx : 1;
      group.sy = cy > 0 ? group.ext.cy / cy : 1;
    }
  }

  scale(): { sx: number; sy: number } {
    return {
      sx: this.groups.reduce((product, group) => product * group.sx, 1),
      sy: this.groups.reduce((product, group) => product * group.sy, 1)
    };
  }
}
