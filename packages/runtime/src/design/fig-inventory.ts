import type { FigFile } from "./fig-file.js";
import {
  arr,
  isUserPage,
  nearestSelfOrAncestor,
  num,
  pageOf,
  rec,
  str,
  type FigTree
} from "../tools/artifact/fig-nodes.js";

/**
 * What a Figma file holds besides tokens: its components (component sets
 * with their variant count) on the user's pages, and the images its layers
 * fill with — embedded in the ZIP container or a document blob — flagged when
 * they sit inside a component (logos, icons).
 */

export interface FigComponent {
  name: string;
  page: string;
  description: string;
  variants: number;
}

export interface FigImageUse {
  hash: string;
  name: string;
  inComponent: boolean;
  bytes: Uint8Array;
}

export function figComponents(tree: FigTree): FigComponent[] {
  const out: FigComponent[] = [];
  for (const node of tree.nodes) {
    const page = pageOf(tree, node);
    if (!isUserPage(page)) continue;
    const parent = tree.byId.get(tree.parentOf.get(tree.idOf.get(node)!) ?? "");
    if (node.type === "SYMBOL" && parent?.isStateGroup === true) continue;
    const variants =
      node.isStateGroup === true
        ? (tree.children.get(tree.idOf.get(node)!) ?? []).filter((c) => c.type === "SYMBOL").length
        : 0;
    if (node.type !== "SYMBOL" && variants === 0) continue;
    out.push({
      name: str(node.name),
      page: str(page?.name),
      description: str(node.symbolDescription) || str(node.description),
      variants
    });
  }
  return out;
}

export function figImages(tree: FigTree, fig: FigFile): FigImageUse[] {
  const out = new Map<string, FigImageUse>();
  const blobs = arr(fig.message.blobs);
  for (const node of tree.nodes) {
    for (const entry of arr(node.fillPaints)) {
      const paint = rec(entry);
      const image = rec(paint?.image);
      const hash = image?.hash instanceof Uint8Array ? Buffer.from(image.hash).toString("hex") : "";
      if (!paint || paint.type !== "IMAGE" || !hash) continue;
      const blob = num(image?.dataBlob);
      const fromBlob = blob === null ? null : rec(blobs[blob])?.bytes;
      const bytes = fig.images.get(hash) ?? (fromBlob instanceof Uint8Array ? fromBlob : null);
      if (!bytes) continue;
      const inComponent =
        nearestSelfOrAncestor(tree, node, "component", (n) => n.type === "SYMBOL") !== null;
      const previous = out.get(hash);
      out.set(hash, {
        hash,
        name: previous?.name || str(image?.name) || str(node.name),
        inComponent: (previous?.inComponent ?? false) || inComponent,
        bytes
      });
    }
  }
  return [...out.values()];
}
