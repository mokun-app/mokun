import { describe, expect, it } from "vitest";

import {
  coerceDynamicBrowserRecords,
  historyIncludesWebCollectionExecution,
  historyRecommendedDynamicBrowser,
  isWebFetchCollectionCall,
  resolveWebCollectionContext,
  shouldOfferWebCollectionLoopRecovery,
  shouldRedirectWebCollectionDetour
} from "./web-collection-policy.js";
import { RECOVERY_BUDGETS } from "../turn/run/recovery-budgets.js";

const MAX_WEB_COLLECTION_DETOUR_REDIRECTS = RECOVERY_BUDGETS.webCollectionDetour.limit;

describe("web collection detour policy", () => {
  it("detects prior canonical collection execution from tool results", () => {
    expect(
      historyIncludesWebCollectionExecution([
        {
          role: "tool",
          content: JSON.stringify({
            tool: "web_fetch",
            mode: "collect",
            output_path: ".mokun/web-collections/pixelfed-social-ausdem-rahmen.jsonl"
          })
        }
      ])
    ).toBe(true);
  });

  it("keeps legacy web_collect output paths readable in old history", () => {
    expect(
      historyIncludesWebCollectionExecution([
        {
          role: "tool",
          content: JSON.stringify({
            success: true,
            output_path: ".mokun/web-collections/pixelfed-social-ausdem-rahmen.jsonl"
          })
        }
      ])
    ).toBe(true);
  });

  it("reads pretty-printed JSON and re-reads a message whose content changed", () => {
    const message = { role: "tool", content: "no collection here" };
    expect(historyIncludesWebCollectionExecution([message])).toBe(false);
    message.content = JSON.stringify({ tool: "web_fetch", mode: "collect" }, null, 2);
    expect(historyIncludesWebCollectionExecution([message])).toBe(true);
    expect(historyIncludesWebCollectionExecution([message])).toBe(true);
    expect(
      historyIncludesWebCollectionExecution([
        { role: "tool", content: JSON.stringify({ tool: "web_fetch", mode: "read" }, null, 2) },
        { role: "assistant", content: '"tool":"web_fetch","mode":"collect"' }
      ])
    ).toBe(false);
  });

  it("does not treat a workspace tree listing of leftover jsonl as a prior collect", () => {
    expect(
      historyIncludesWebCollectionExecution([
        {
          role: "tool",
          content:
            "tree:\nindex.html\nserver.js\ndata/web-collections/atlassian-admin-api-jsm.jsonl\njs/app.js"
        }
      ])
    ).toBe(false);
  });

  it("arms collection context only from this submit's web intent (snapshot view)", () => {
    expect(
      resolveWebCollectionContext({
        hasWebFetchTool: true,
        webIntent: "collection"
      })
    ).toBe(true);
    expect(
      resolveWebCollectionContext({
        hasWebFetchTool: true,
        webIntent: "none"
      })
    ).toBe(false);
    expect(
      resolveWebCollectionContext({
        hasWebFetchTool: false,
        webIntent: "collection"
      })
    ).toBe(false);
  });

  it("does not offer collection loop recovery for local browser QA", () => {
    expect(
      shouldOfferWebCollectionLoopRecovery({
        hasWebFetchTool: true,
        webIntent: "none",
        usesBrowserQaTool: true
      })
    ).toBe(false);
    expect(
      shouldOfferWebCollectionLoopRecovery({
        hasWebFetchTool: true,
        webIntent: "collection",
        usesBrowserQaTool: true
      })
    ).toBe(true);
  });

  it("does not redirect browser detours after canonical collection already ran", () => {
    expect(
      shouldRedirectWebCollectionDetour({
        hasWebCollectionContext: true,
        webCollectionAlreadyRan: true,
        dynamicBrowserRecommended: false,
        detourRedirectCount: 0,
        toolCallsIncludeWebFetchCollection: false,
        usesStaticWebFetch: false,
        usesBrowserQaTool: true
      })
    ).toBe(false);
  });

  it("redirects browser detours before collection runs, up to the cap", () => {
    const base = {
      hasWebCollectionContext: true,
      webCollectionAlreadyRan: false,
      dynamicBrowserRecommended: false,
      toolCallsIncludeWebFetchCollection: false,
      usesStaticWebFetch: false,
      usesBrowserQaTool: true
    };
    expect(shouldRedirectWebCollectionDetour({ ...base, detourRedirectCount: 0 })).toBe(true);
    expect(
      shouldRedirectWebCollectionDetour({
        ...base,
        detourRedirectCount: MAX_WEB_COLLECTION_DETOUR_REDIRECTS - 1
      })
    ).toBe(true);
    expect(
      shouldRedirectWebCollectionDetour({
        ...base,
        detourRedirectCount: MAX_WEB_COLLECTION_DETOUR_REDIRECTS
      })
    ).toBe(false);
  });

  it("judges what the turn did: a text-only turn is never a detour", () => {
    const base = {
      hasWebCollectionContext: true,
      webCollectionAlreadyRan: false,
      dynamicBrowserRecommended: false,
      detourRedirectCount: 0,
      toolCallsIncludeWebFetchCollection: false,
      usesStaticWebFetch: false,
      usesBrowserQaTool: false
    };
    expect(shouldRedirectWebCollectionDetour(base)).toBe(false);
    expect(shouldRedirectWebCollectionDetour({ ...base, usesStaticWebFetch: true })).toBe(true);
    expect(
      shouldRedirectWebCollectionDetour({
        ...base,
        usesStaticWebFetch: true,
        detourRedirectCount: 1
      })
    ).toBe(true);
  });

  it("allows browser tools when dynamic_browser_recommended was returned", () => {
    expect(
      shouldRedirectWebCollectionDetour({
        hasWebCollectionContext: true,
        webCollectionAlreadyRan: false,
        dynamicBrowserRecommended: true,
        detourRedirectCount: 0,
        toolCallsIncludeWebFetchCollection: false,
        usesStaticWebFetch: false,
        usesBrowserQaTool: true
      })
    ).toBe(false);
    expect(
      historyRecommendedDynamicBrowser([
        {
          role: "tool",
          content: JSON.stringify({ dynamic_browser_recommended: true })
        }
      ])
    ).toBe(true);
    expect(
      historyRecommendedDynamicBrowser([
        {
          role: "tool",
          content: JSON.stringify({ dynamic_browser_recommended: true }, null, 2)
        }
      ])
    ).toBe(true);
  });

  it("reads only the current request's history for a collection or a browser hint", () => {
    const collected = {
      role: "tool",
      content: JSON.stringify({ tool: "web_fetch", mode: "collect" })
    };
    const hinted = { role: "tool", content: JSON.stringify({ dynamic_browser_recommended: true }) };
    const earlier = [collected, hinted, { role: "user", content: "next task" }];
    expect(historyIncludesWebCollectionExecution(earlier)).toBe(false);
    expect(historyRecommendedDynamicBrowser(earlier)).toBe(false);
    expect(historyIncludesWebCollectionExecution([...earlier, collected])).toBe(true);
    expect(historyRecommendedDynamicBrowser([...earlier, hinted])).toBe(true);
  });

  it("recognizes only web_fetch collection-mode calls as current-turn completion", () => {
    expect(
      isWebFetchCollectionCall({
        function: { name: "web_fetch", arguments: JSON.stringify({ mode: "collect" }) }
      })
    ).toBe(true);
    expect(
      isWebFetchCollectionCall({
        function: { name: "web_fetch", arguments: JSON.stringify({ mode: "fetch" }) }
      })
    ).toBe(false);
    expect(
      isWebFetchCollectionCall({
        function: { name: "web_collect", arguments: JSON.stringify({ mode: "collect" }) }
      })
    ).toBe(false);
  });
});

describe("coerceDynamicBrowserRecords", () => {
  it("keeps image/metric-only post cards even with no caption text", () => {
    const records = coerceDynamicBrowserRecords(
      {
        records: [
          {
            kind: "dom_item",
            text: "",
            url: "https://x/p/1",
            image_url: "https://x/a.jpg",
            metrics: { likes: 24, comments: 0, shares: 1 }
          },
          { kind: "dom_item", text: "" }
        ]
      },
      "https://x"
    );
    // The metric/url/image card survives; the empty fragment is dropped.
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      url: "https://x/p/1",
      image_url: "https://x/a.jpg",
      metrics: { likes: 24, comments: 0, shares: 1 }
    });
  });

  it("still drops records with neither text, url, image, nor metrics", () => {
    const records = coerceDynamicBrowserRecords(
      { records: [{ kind: "dom_item", text: "hi" }] },
      "https://x"
    );
    expect(records).toHaveLength(0);
  });
});
