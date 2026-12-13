import type { ToolDisplayExamples } from "../tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  list_artifacts: {
    success: JSON.stringify({
      success: true,
      path: "artifacts",
      entries: ["dir artifacts/archive", "file artifacts/trip-plan.html"],
      items: [
        { kind: "dir", path: "artifacts/archive" },
        {
          kind: "file",
          path: "artifacts/trip-plan.html",
          bytes: 12044,
          manifest: { title: "Trip plan", type: "html", versions: 2 }
        }
      ]
    }),
    shows: ["list"],
    outcome: "2 entries"
  },
  read_artifact: {
    success: JSON.stringify({
      success: true,
      path: "artifacts/trip-plan.html",
      content: "<!doctype html><title>Trip plan</title>",
      contentMode: "full",
      truncated: false,
      totalLength: 40,
      versions: []
    }),
    shows: []
  },
  get_artifact_craft: {
    success: JSON.stringify({
      success: true,
      family: "dashboard",
      craft: "Lead with the one number the reader came for.",
      message: "Craft doctrine for this family."
    }),
    shows: []
  }
};
