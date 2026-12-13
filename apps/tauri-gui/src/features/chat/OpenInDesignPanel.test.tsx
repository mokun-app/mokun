// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState, type JSX } from "react";
import { describe, expect, it, vi } from "vitest";

import type { DesignFolderView } from "../../domain/design-folder.js";
import {
  useOpenInDesignTarget,
  type OpenInDesignOutcome,
  type OpenInDesignPort
} from "./OpenInDesignPanel.js";

const folder = (id: string, name: string): DesignFolderView => ({
  id,
  name,
  createdAt: 1,
  updatedAt: 1,
  readOnlyPathCount: 0,
  documentCount: 0
});

/** A file's context menu entry: the dialog presentation, over a port whose folder list grows on create. */
function Offer(props: {
  open: OpenInDesignPort["open"];
  openExisting?: OpenInDesignPort["openExisting"];
}): JSX.Element {
  const [folders, setFolders] = useState([folder("f1", "Brand X")]);
  const design = useOpenInDesignTarget("light", {
    folders,
    open: props.open,
    openExisting: props.openExisting ?? vi.fn(),
    createFolder: async (name) => {
      setFolders((prev) => [...prev, folder("f2", name)]);
      return { folderId: "f2" };
    }
  });
  return (
    <>
      <button
        type="button"
        onClick={() =>
          design.offer({ sessionId: "s1", ref: "artifacts/a.html", pageName: "a.html" })
        }
      >
        offer
      </button>
      {design.dialog}
    </>
  );
}

describe("Open in Design dialog", () => {
  it("creates a project in the dialog and opens the page in it", async () => {
    const open = vi.fn(async (): Promise<OpenInDesignOutcome> => ({ kind: "opened" }));
    render(<Offer open={open} />);
    fireEvent.click(screen.getByRole("button", { name: "offer" }));
    fireEvent.click(screen.getByRole("button", { name: "New project…" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Project name" }), {
      target: { value: "Campaign" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    const campaign = await screen.findByRole("radio", { name: /Campaign/ });
    await waitFor(() => expect(campaign.getAttribute("aria-checked")).toBe("true"));
    fireEvent.click(screen.getByRole("button", { name: "Open in Design" }));
    await waitFor(() =>
      expect(open).toHaveBeenCalledWith(
        { sessionId: "s1", ref: "artifacts/a.html", pageName: "a.html" },
        "f2",
        false
      )
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("offers the design a first try found instead of making a second one, and makes another on request", async () => {
    const open = vi
      .fn<OpenInDesignPort["open"]>()
      .mockResolvedValueOnce({ kind: "existing", designId: "d3" })
      .mockResolvedValueOnce({ kind: "opened" });
    const openExisting = vi.fn();
    render(<Offer open={open} openExisting={openExisting} />);
    fireEvent.click(screen.getByRole("button", { name: "offer" }));
    fireEvent.click(screen.getByRole("button", { name: "Open in Design" }));
    expect((await screen.findByText("“a.html” is already in a design.")).tagName).toBe("SPAN");
    fireEvent.click(screen.getByRole("button", { name: "Create another" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(open).toHaveBeenLastCalledWith(
      { sessionId: "s1", ref: "artifacts/a.html", pageName: "a.html" },
      null,
      true
    );
    expect(openExisting).not.toHaveBeenCalled();
  });

  it("opens the existing design from the dialog", async () => {
    const open = vi.fn<OpenInDesignPort["open"]>().mockResolvedValue({
      kind: "existing",
      designId: "d3"
    });
    const openExisting = vi.fn();
    render(<Offer open={open} openExisting={openExisting} />);
    fireEvent.click(screen.getByRole("button", { name: "offer" }));
    fireEvent.click(screen.getByRole("button", { name: "Open in Design" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open the existing design" }));
    expect(openExisting).toHaveBeenCalledWith("d3");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(open).toHaveBeenCalledTimes(1);
  });
});
