/**
 * A {@link ChartSpec} as the data rows and number format pptxgenjs charts take
 * (native PowerPoint charts: presentations and the editable deck export).
 */

import type { ChartSpec } from "./chart-spec.js";

export interface PptxChartSeries {
  name: string;
  labels?: string[];
  values: number[];
}

export function chartData(chart: ChartSpec): PptxChartSeries[] {
  if (chart.type === "scatter") {
    const xs = chart.series[0]?.x ?? chart.series[0]?.values.map((_, i) => i + 1) ?? [];
    return [
      { name: "X", values: xs },
      ...chart.series.map((s) => ({ name: s.name, values: s.values }))
    ];
  }
  return chart.series.map((s) => ({
    name: s.name,
    labels: chart.categories,
    values: s.values.map((v) => (Number.isFinite(v) ? v : 0))
  }));
}

export function numberFormat(chart: ChartSpec): string {
  if (chart.unit === "%") return '0.##"%"';
  const suffix = chart.unit ? ` "${chart.unit.replace(/"/g, "")}"` : "";
  return `#,##0.##${suffix}`;
}
