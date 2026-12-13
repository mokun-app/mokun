/**
 * Writes the layouts `artifact-export-pptx-masters.ts` plans (the crops and svgs
 * of their pictures are noted in `patches` for the post-process). pptxgenjs's
 * `defineSlideMaster` takes pictures, and a text object with one string and one
 * look; a text box has styled runs and a native shape its paints and outline,
 * so each is made the way a slide's is (on a scratch deck) and put in the
 * layout in the place the picture API left for it.
 */

import { newPptxDeck, type PptxDeck } from "./artifact-export-pptx.js";
import type { MasterLayout } from "./artifact-export-pptx-masters.js";
import {
  noteGradientText,
  type GradientTextPatches
} from "./artifact-export-pptx-gradient-text.js";
import { notePicturePatch, type PicturePatches } from "./artifact-export-pptx-pictures.js";
import { layerPicture, layerShape, textBoxShape } from "./artifact-export-pptx-shapes.js";

/** PowerPoint's own naming: "Layout 1", "Layout 2" … */
export const layoutName = (index: number): string => `Layout ${index + 1}`;

export async function defineLayouts(
  deck: PptxDeck,
  layouts: readonly MasterLayout[],
  inchPerPx: number,
  patches: PicturePatches,
  gradients: GradientTextPatches
): Promise<void> {
  const scratch = layouts.some((layout) =>
    layout.parts.some((part) => "box" in part || ("layer" in part && part.layer.shape))
  )
    ? (await newPptxDeck("layouts", 1, 1)).addSlide()
    : null;
  for (const [index, layout] of layouts.entries()) {
    const counts = { Picture: 0, Shape: 0, Text: 0 };
    const objects = layout.parts.map((part) => {
      if (!("layer" in part) || part.layer.shape) return { text: { text: "", options: {} } };
      const name = `Picture ${++counts.Picture}`;
      notePicturePatch(patches, `layout:${layoutName(index)}`, name, part.layer);
      return { image: layerPicture(part.layer, inchPerPx, name) };
    });
    deck.defineSlideMaster({
      title: layoutName(index),
      ...(layout.background
        ? { background: { data: `image/png;base64,${layout.background.toString("base64")}` } }
        : {}),
      objects
    });
    const shapes = deck.slideLayouts.find((candidate) => candidate._name === layoutName(index))!;
    layout.parts.forEach((part, at) => {
      if (!scratch) return;
      if ("box" in part) {
        const name = `Text ${++counts.Text}`;
        noteGradientText(gradients, `layout:${layoutName(index)}`, name, part.box);
        const { runs, options } = textBoxShape(part.box, inchPerPx, name);
        scratch.addText(runs, options);
      } else if ("layer" in part && part.layer.shape) {
        const name = `Shape ${++counts.Shape}`;
        notePicturePatch(patches, `layout:${layoutName(index)}`, name, part.layer);
        const { type, options } = layerShape(part.layer, inchPerPx, name);
        scratch.addShape(type, options);
      } else return;
      shapes._slideObjects[at] = scratch._slideObjects[scratch._slideObjects.length - 1];
    });
  }
}
