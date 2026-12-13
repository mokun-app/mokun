import { describe, expect, it } from "vitest";
import {
  folderRejection,
  clipboardAttachmentFiles,
  dragCarriesFiles,
  nativeRejectionReason,
  physicalToCss,
  pointInsideRect,
  readDroppedFiles
} from "./attachment-input.js";

function files(list: File[]): FileList {
  return Object.assign([...list], {
    item: (index: number) => list[index] ?? null
  }) as unknown as FileList;
}

function clipboard(
  list: File[],
  data: Record<string, string>
): Pick<DataTransfer, "files" | "getData" | "types"> {
  return {
    files: files(list),
    types: [...(list.length > 0 ? ["Files"] : []), ...Object.keys(data)],
    getData: (type: string) => data[type] ?? ""
  };
}

describe("clipboardAttachmentFiles", () => {
  const shot = new File(["px"], "image.png", { type: "image/png" });

  it("attaches pasted screenshots and copied files", () => {
    expect(clipboardAttachmentFiles(clipboard([shot], {}))).toEqual([shot]);
    // A copied file carries its name as plain text but no HTML.
    expect(clipboardAttachmentFiles(clipboard([shot], { "text/plain": "image.png" }))).toEqual([
      shot
    ]);
    // Browser "copy image": HTML without plain text.
    expect(
      clipboardAttachmentFiles(clipboard([shot], { "text/html": "<img src=x>", "text/plain": "" }))
    ).toEqual([shot]);
  });

  it("leaves text and rich-text pastes to the editor", () => {
    expect(clipboardAttachmentFiles(clipboard([], { "text/plain": "hello" }))).toEqual([]);
    expect(
      clipboardAttachmentFiles(
        clipboard([shot], { "text/plain": "Quarterly numbers", "text/html": "<p>Quarterly</p>" })
      )
    ).toEqual([]);
    expect(clipboardAttachmentFiles(null)).toEqual([]);
  });

  it("leaves a large text paste to the editor, rich text included", () => {
    const long = "row\n".repeat(60);
    expect(clipboardAttachmentFiles(clipboard([], { "text/plain": long }))).toEqual([]);
    expect(
      clipboardAttachmentFiles(
        clipboard([shot], { "text/plain": long, "text/html": "<pre>rows</pre>" })
      )
    ).toEqual([]);
  });
});

describe("readDroppedFiles", () => {
  it("splits folders from files", () => {
    const a = new File(["a"], "a.txt");
    const folder = new File([""], "photos");
    const items = [
      { kind: "file", webkitGetAsEntry: () => ({ isDirectory: false, name: "a.txt" }) },
      { kind: "file", webkitGetAsEntry: () => ({ isDirectory: true, name: "photos" }) }
    ] as unknown as DataTransferItemList;
    expect(readDroppedFiles({ files: files([a, folder]), items })).toEqual({
      files: [a],
      folders: ["photos"]
    });
    expect(
      readDroppedFiles({ files: files([a]), items: [] as unknown as DataTransferItemList })
    ).toEqual({
      files: [a],
      folders: []
    });
    expect(readDroppedFiles(null)).toEqual({ files: [], folders: [] });
  });

  it("detects file drags only", () => {
    expect(dragCarriesFiles(["Files"])).toBe(true);
    expect(dragCarriesFiles(["text/plain"])).toBe(false);
    expect(dragCarriesFiles(undefined)).toBe(false);
  });
});

describe("drop geometry", () => {
  const rect = { left: 10, top: 10, right: 110, bottom: 60, width: 100, height: 50 };

  it("hit-tests CSS pixels and converts physical positions", () => {
    expect(pointInsideRect({ x: 50, y: 20 }, rect)).toBe(true);
    expect(pointInsideRect({ x: 5, y: 20 }, rect)).toBe(false);
    expect(pointInsideRect({ x: 0, y: 0 }, { ...rect, width: 0, height: 0 })).toBe(false);
    expect(physicalToCss({ x: 200, y: 100 }, 2)).toEqual({ x: 100, y: 50 });
    expect(physicalToCss({ x: 200, y: 100 }, 0)).toEqual({ x: 200, y: 100 });
  });

  it("maps native rejection reasons to copy", () => {
    expect(nativeRejectionReason("folder", "photos")).toBe(folderRejection("photos"));
    expect(folderRejection("photos")).toContain("“photos”");
    expect(nativeRejectionReason("limit", "x")).toContain("Too many");
    expect(nativeRejectionReason("unavailable", "x")).toContain("unavailable");
  });
});
