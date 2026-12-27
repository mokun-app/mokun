import type { ToolDisplayExamples } from "../definitions/tool-display-examples.js";

export const DISPLAY_EXAMPLES: ToolDisplayExamples = {
  web_search: {
    success: JSON.stringify([
      {
        title: "Composting basics",
        url: "https://garden.example/compost",
        snippet: "How to start a compost heap.",
        source: "web"
      },
      {
        title: "Raised bed layouts",
        url: "https://garden.example/beds",
        snippet: "Layouts for small yards.",
        source: "web"
      }
    ]),
    args: { query: "compost basics" },
    shows: ["list"],
    outcome: "2 results"
  },
  deep_research: {
    success:
      "# Deep research: Compost basics\n\nDate: 2026-01-15\n\n## Queries run\n- compost basics\n\n## Sources\n[S1] Composting basics — https://garden.example/compost\n\nKey findings per source:\n### S1 · garden.example\nA heap needs green and brown layers.\n",
    args: { topic: "Compost basics" },
    shows: ["list"]
  },
  web_fetch: {
    success: JSON.stringify({
      url: "https://garden.example/compost",
      title: "Compost basics",
      size: 20480,
      status: 200
    }),
    args: { url: "https://garden.example/compost" },
    shows: ["facts"],
    failure: "Error: Fetch failed: HTTP 404 for https://garden.example/missing"
  },
  web_scrape: {
    success: JSON.stringify({
      success: true,
      url: "https://garden.example/beds",
      count: 2,
      records: [
        {
          id: "1",
          source_url: "https://garden.example/beds",
          kind: "heading",
          text: "Raised beds"
        },
        {
          id: "2",
          source_url: "https://garden.example/beds",
          kind: "list_item",
          text: "Cedar frame"
        }
      ]
    }),
    args: { url: "https://garden.example/beds" },
    shows: ["facts", "list"],
    outcome: "2 records",
    failure: JSON.stringify({
      success: false,
      url: "https://garden.example/beds",
      error: "Fetch failed: timed out"
    })
  },
  web_collect: {
    success: JSON.stringify({
      success: true,
      mode: "web_collection",
      urls: ["https://garden.example/beds", "https://garden.example/soil"],
      record_count: 14,
      output_path: "artifacts/collect/beds.jsonl",
      pages: [
        {
          url: "https://garden.example/beds",
          engine: "static",
          title: "Raised beds",
          markdown_chars: 4200
        },
        { url: "https://garden.example/soil", engine: "static", error: "HTTP 503" }
      ]
    }),
    args: { urls: ["https://garden.example/beds"] },
    shows: ["facts", "list"],
    outcome: "14 records · 2 pages",
    failure: JSON.stringify({
      success: false,
      error:
        "web_collect: none of the 1 URL(s) could be fetched — https://garden.example/beds: HTTP 503"
    })
  },
  web_monitor: {
    success: JSON.stringify({
      success: true,
      url: "https://garden.example/prices",
      path: ".mokun/web-monitor/prices.json",
      changed: true,
      title: "Seed prices",
      added: ["Tomato seeds 3.50"],
      removed: ["Tomato seeds 3.20"]
    }),
    args: { url: "https://garden.example/prices" },
    shows: ["facts"],
    failure: JSON.stringify({
      success: false,
      url: "https://garden.example/prices",
      error: "Fetch failed: timed out"
    })
  },
  download_file: {
    success: JSON.stringify({
      success: true,
      path: "uploads/seed-guide.pdf",
      size_bytes: 482304,
      http_status: 200,
      url: "https://garden.example/files/seed-guide.pdf"
    }),
    args: { url: "https://garden.example/files/seed-guide.pdf" },
    shows: ["facts", "list"],
    failure: JSON.stringify({
      success: false,
      error: "Download failed: HTTP 404. Try a different URL.",
      url: "https://garden.example/files/seed-guide.pdf"
    })
  }
};
