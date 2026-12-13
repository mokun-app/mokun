import type { ToolDisplayExamples } from "../tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  create_presentation: {
    success: JSON.stringify({
      success: true,
      outputPath: "/work/artifacts/product-launch.pptx",
      path: "artifacts/product-launch.pptx",
      slideCount: 8,
      mode: "create",
      status: "ok",
      mutate: { requested: 8, applied: 8, total: 8 },
      message: "Presentation saved (8 slides)."
    }),
    shows: ["facts"]
  }
};
