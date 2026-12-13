// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DOCSYNC_BUSY_POLL_MS, DocSyncView } from "./DocSyncView.js";
import type { DocSyncStatusView } from "../../domain/settings-extras.js";

function status(overrides: Partial<DocSyncStatusView> = {}): DocSyncStatusView {
  return {
    enabled: true,
    state: "ready",
    detected: [
      { tech: "react", version: "19.1.0" },
      { tech: "vitest", version: "3.2.4" }
    ],
    synced: [{ tech: "react", version: "19.1.0", pages: 42 }],
    errorMessage: null,
    ...overrides
  };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("DocSyncView", () => {
  it("lists detected libraries with the pages fetched for each", async () => {
    const actions = { loadStatus: vi.fn().mockResolvedValue(status()), syncNow: vi.fn() };
    render(<DocSyncView mode="light" actions={actions} />);

    expect(await screen.findByText("react")).toBeDefined();
    expect(screen.getAllByTestId("docsync-library")).toHaveLength(2);
    expect(screen.getByText("42 doc pages")).toBeDefined();
    expect(screen.getByText("Not fetched yet")).toBeDefined();
    // The on/off switch lives in the Customize › DocSync toggle card; the
    // modal header owns the title.
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByText("DocSync")).toBeNull();
  });

  it("syncs now, shows the busy state and polls until the runtime settles", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const loadStatus = vi
      .fn()
      .mockResolvedValueOnce(status({ synced: [] }))
      .mockResolvedValueOnce(status({ state: "syncing", synced: [] }))
      .mockResolvedValue(status());
    const syncNow = vi.fn().mockResolvedValue(true);
    render(<DocSyncView mode="dark" actions={{ loadStatus, syncNow }} />);
    await screen.findByText("react");

    fireEvent.click(screen.getByText("Sync now"));
    await waitFor(() => expect(syncNow).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Looking for libraries…")).toBeDefined();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(DOCSYNC_BUSY_POLL_MS);
    });
    expect(await screen.findByText("Fetching docs…")).toBeDefined();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(DOCSYNC_BUSY_POLL_MS);
    });
    expect(await screen.findByText("42 doc pages")).toBeDefined();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("disables Sync now and explains the switch while DocSync is off", async () => {
    const actions = {
      loadStatus: vi.fn().mockResolvedValue(status({ enabled: false, synced: [] })),
      syncNow: vi.fn()
    };
    render(<DocSyncView mode="light" actions={actions} />);

    expect(
      await screen.findByText("Turn on DocSync above to fetch documentation for these libraries.")
    ).toBeDefined();
    expect(screen.getByText("Sync now").closest("button")?.disabled).toBe(true);
    expect(screen.getAllByText("—")).toHaveLength(2);
  });

  it("surfaces runtime errors and the empty-manifest hint", async () => {
    const actions = {
      loadStatus: vi
        .fn()
        .mockResolvedValue(
          status({ detected: [], synced: [], state: "error", errorMessage: "Fetch failed" })
        ),
      syncNow: vi.fn()
    };
    render(<DocSyncView mode="light" actions={actions} />);

    expect((await screen.findByRole("alert")).textContent).toContain("Fetch failed");
    expect(screen.getByText(/No known libraries found yet/)).toBeDefined();
  });

  it("reports an unreachable runtime", async () => {
    render(
      <DocSyncView
        mode="light"
        actions={{ loadStatus: vi.fn().mockResolvedValue(null), syncNow: vi.fn() }}
      />
    );

    expect(
      await screen.findByText("DocSync status is not available — connect to the Mokun runtime.")
    ).toBeDefined();
  });
});
