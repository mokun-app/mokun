// @vitest-environment jsdom
import { render, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ArtifactPageFrame } from "./ArtifactPageFrame.js";

const BASE = `mokun-design://localhost/${"a".repeat(32)}/`;

describe("ArtifactPageFrame", () => {
  it("shows the newly picked file at once and never loads the old one again", async () => {
    const stage = vi.fn(async (_c: string, _s: string, ref: string) => `${BASE}${ref}`);
    const port = {
      connectionId: "c1",
      frame: { stage, release: vi.fn(async () => undefined) }
    };
    const view = render(
      <ArtifactPageFrame
        mode="light"
        port={port}
        sessionId="s1"
        relativePath="artifacts/a/one.html"
      />
    );
    await waitFor(() => expect(stage).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(view.container.querySelector("iframe")).not.toBeNull());
    // Every iframe the frame ever mounts, in order: a reload of the old page would show up here.
    const mounted: string[] = [];
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          const frame =
            node instanceof HTMLIFrameElement
              ? node
              : node instanceof Element
                ? node.querySelector("iframe")
                : null;
          if (frame) mounted.push(frame.getAttribute("src") ?? "");
        }
      }
    }).observe(view.container, { childList: true, subtree: true });
    view.rerender(
      <ArtifactPageFrame
        mode="light"
        port={port}
        sessionId="s1"
        relativePath="artifacts/b/two.html"
      />
    );
    await waitFor(() => expect(stage).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(mounted.length).toBeGreaterThan(0));
    expect(
      mounted.every((src) => src.includes("two.html")),
      mounted.join(" ")
    ).toBe(true);
    expect(stage.mock.calls.map((call) => call[2])).toEqual([
      "artifacts/a/one.html",
      "artifacts/b/two.html"
    ]);
  });
});
