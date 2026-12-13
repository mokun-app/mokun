// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { CompareOutcome } from "../../domain/compare-app.js";
import type { CompareAddresses } from "./compare-addresses.js";
import { useCanvasCompare, type CanvasCompare } from "./use-canvas-compare.js";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const PRICING = "http://localhost:5173/pricing";

const compared: CompareOutcome = {
  kind: "compared",
  appUrl: PRICING,
  mockupPng: "AAAA",
  appPng: "BBBB",
  differences: [
    { subject: "button", property: "backgroundColor", mockup: "#0e7490", app: "#7c3aed" }
  ],
  omitted: 0
};

function Harness(props: { compare: CanvasCompare }) {
  const control = useCanvasCompare(
    "light",
    props.compare,
    "desktop",
    ".mokun/mockups/pricing/index.html"
  );
  return (
    <>
      <button type="button" onClick={control.open}>
        open
      </button>
      {control.panel}
    </>
  );
}

/** The runtime's list in memory: `remember` puts the address first. */
function fakeAddresses(initial: string[] = []): CompareAddresses & { list: string[] } {
  const store = {
    list: initial,
    read: async () => store.list,
    remember: async (address: string) => {
      store.list = [address, ...store.list.filter((entry) => entry !== address)];
      return store.list;
    }
  };
  return store;
}

const start = (run: CanvasCompare["run"], addresses: CompareAddresses = fakeAddresses()) => {
  render(<Harness compare={{ run, addresses }} />);
  fireEvent.click(screen.getByText("open"));
};

const type = (address: string) =>
  fireEvent.change(screen.getByLabelText("Address of the running route"), {
    target: { value: address }
  });

describe("Compare with the running app", () => {
  it("sends the address at the page's device and shows both pictures and the differences", async () => {
    const run = vi.fn().mockResolvedValue(compared);
    start(run);
    type(PRICING);
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));

    await screen.findByText("Button: background color differs (mockup #0e7490 · app #7c3aed)");
    expect(run).toHaveBeenCalledWith({
      address: PRICING,
      device: "desktop",
      confirmedHost: undefined
    });
    expect(screen.getByAltText("Mockup")).toBeTruthy();
    expect(screen.getByAltText("Running app")).toBeTruthy();
  });

  it("says so when nothing differs", async () => {
    start(vi.fn().mockResolvedValue({ ...compared, differences: [] }));
    type(PRICING);
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    await screen.findByText("No differences found.");
  });

  it("asks before opening a host that is not this computer, and sends the confirmed host", async () => {
    const run = vi
      .fn()
      .mockResolvedValueOnce({ kind: "needsConfirmation", host: "staging.example.com" })
      .mockResolvedValueOnce(compared);
    start(run);
    type("https://staging.example.com/pricing");
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));

    await screen.findByText("Open staging.example.com?");
    expect(run).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Open and compare" }));
    await screen.findByText("Differences");
    expect(run).toHaveBeenLastCalledWith({
      address: "https://staging.example.com/pricing",
      device: "desktop",
      confirmedHost: "staging.example.com"
    });
  });

  it("drops the question when the user cancels it", async () => {
    const run = vi.fn().mockResolvedValue({ kind: "needsConfirmation", host: "10.0.0.5" });
    start(run);
    type("http://10.0.0.5:3000/");
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    await screen.findByText("Open 10.0.0.5?");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText("Open 10.0.0.5?")).toBeNull();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("shows the runtime's reason for a failure", async () => {
    start(vi.fn().mockResolvedValue({ kind: "failed", message: "This address is refused." }));
    type("http://169.254.169.254/");
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    await screen.findByText("This address is refused.");
  });

  it("remembers the compared address in the runtime's list and offers it again", async () => {
    const run = vi.fn().mockResolvedValue(compared);
    const addresses = fakeAddresses(["http://localhost:3000/"]);
    start(run, addresses);
    type(PRICING);
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    await screen.findByText("Differences");
    await waitFor(() => expect(addresses.list).toEqual([PRICING, "http://localhost:3000/"]));
    cleanup();

    start(run, addresses);
    fireEvent.click(await screen.findByRole("button", { name: "http://localhost:3000/" }));
    await waitFor(() =>
      expect(
        (screen.getByLabelText("Address of the running route") as HTMLInputElement).value
      ).toBe("http://localhost:3000/")
    );
  });

  it("does not send a blank address", () => {
    const run = vi.fn();
    start(run);
    expect((screen.getByRole("button", { name: "Compare" }) as HTMLButtonElement).disabled).toBe(
      true
    );
    expect(run).not.toHaveBeenCalled();
  });
});
