import type { ToolDisplayExamples } from "../tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  run_analysis: {
    success: JSON.stringify({
      success: true,
      result: '{"north":1200,"south":950}',
      rowCount: 48,
      columns: ["region", "amount"],
      plots: [{ path: "artifacts/charts/sales-by-region.png", bytes: 20480 }],
      analyzedFile: "sales.csv"
    }),
    shows: ["facts", "list"],
    failure: JSON.stringify({
      success: false,
      error: "KeyError: 'amount' is not a column of sales.csv"
    })
  }
};
