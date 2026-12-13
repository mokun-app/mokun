// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { lazyPane } from "./lazy-pane.js";

function Pane({ label }: { mode: "light" | "dark"; label: string }) {
  return <p>{label}</p>;
}

describe("lazyPane", () => {
  afterEach(() => vi.restoreAllMocks());

  it("renders the loaded pane", async () => {
    const LazyPane = lazyPane<{ mode: "light" | "dark"; label: string }>(async () => Pane);
    render(<LazyPane mode="light" label="ready" />);
    expect(await screen.findByText("ready")).toBeTruthy();
  });

  it("shows an alert instead of crashing when the import rejects, and Retry re-imports", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const load = vi
      .fn<() => Promise<typeof Pane>>()
      .mockRejectedValueOnce(new Error("chunk 404"))
      .mockResolvedValue(Pane);
    const LazyPane = lazyPane(load);
    render(<LazyPane mode="dark" label="ready" />);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("could not be loaded");
    expect(load).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("ready")).toBeTruthy();
    expect(load).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
