import type { SlideLayout, SlideSpec } from "./presentation-generator-types.js";
import type { PptxSlide, SlideRenderContext } from "./presentation-slide-primitives.js";
import {
  renderTitleSlide,
  renderQuote,
  renderSection
} from "./presentation-slide-layouts-cover.js";
import {
  renderTitleContent,
  renderTwoColumn,
  renderBullets
} from "./presentation-slide-layouts-content.js";
import { renderImageSide } from "./presentation-slide-layouts-media.js";
import { renderTable } from "./presentation-slide-layouts-table.js";
import { renderChartSlide } from "./presentation-slide-layouts-chart.js";

/** Hero layouts sit on the deck's hero master (stronger backdrop, no running header). */
export const HERO_LAYOUTS: ReadonlySet<SlideLayout> = new Set(["title", "section", "quote"]);

export function renderSlideLayout(
  slide: PptxSlide,
  slideSpec: SlideSpec,
  ctx: SlideRenderContext
): void {
  switch (slideSpec.layout) {
    case "title":
      renderTitleSlide(slide, slideSpec, ctx);
      break;
    case "title-content":
      renderTitleContent(slide, slideSpec, ctx);
      break;
    case "two-column":
      renderTwoColumn(slide, slideSpec, ctx);
      break;
    case "image-right":
      renderImageSide(slide, slideSpec, ctx, "right");
      break;
    case "image-left":
      renderImageSide(slide, slideSpec, ctx, "left");
      break;
    case "quote":
      renderQuote(slide, slideSpec, ctx);
      break;
    case "section":
      renderSection(slide, slideSpec, ctx);
      break;
    case "bullets":
      renderBullets(slide, slideSpec, ctx);
      break;
    case "table":
      renderTable(slide, slideSpec, ctx);
      break;
    case "chart":
      renderChartSlide(slide, slideSpec, ctx);
      break;
    case "blank":
    default:
      break;
  }
}
