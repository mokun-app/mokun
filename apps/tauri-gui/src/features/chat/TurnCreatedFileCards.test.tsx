// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { OpenInDesignOutcome } from "./OpenInDesignPanel.js";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { TurnCreatedFile } from "../../application/turn-created-files.js";
import type { DesignExportFormat, DesignPreviewUnit } from "../../domain/design-catalog.js";
import type { DesignExportArtifact } from "../../domain/design-export.js";
import { TurnCreatedFileCards, type CreatedFileCardActions } from "./TurnCreatedFileCards.js";

const onepager: TurnCreatedFile = {
  path: "skill_output/onepager.html",
  displayName: "onepager.html",
  kind: "html",
  diskPath: "/data/p/chats/s1/skill_output/onepager.html",
  inUserFolder: false
};

const report: TurnCreatedFile = {
  path: "/Users/me/Desktop/report.pdf",
  displayName: "report.pdf",
  kind: "pdf",
  diskPath: "/Users/me/Desktop/report.pdf",
  inUserFolder: true
};

function cardActions(overrides: Partial<CreatedFileCardActions> = {}): CreatedFileCardActions {
  return {
    openInCanvas: vi.fn(),
    openWithSystem: vi.fn().mockResolvedValue(undefined),
    openInBrowser: vi.fn().mockResolvedValue(undefined),
    reveal: vi.fn().mockResolvedValue(undefined),
    download: vi.fn().mockResolvedValue("onepager copy.html"),
    revealLabel: "Show in Finder",
    ...overrides
  };
}

describe("TurnCreatedFileCards", () => {
  it("opens a chat HTML file in the Canvas, the system browser on demand", () => {
    const actions = cardActions();
    render(<TurnCreatedFileCards mode="light" files={[onepager]} actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: "Open onepager.html" }));
    expect(actions.openInCanvas).toHaveBeenCalledWith("skill_output/onepager.html");
    expect(actions.openWithSystem).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Browser onepager.html" }));
    expect(actions.openInBrowser).toHaveBeenCalledWith(onepager.diskPath, onepager.path);
    fireEvent.click(screen.getByRole("button", { name: "Download onepager.html" }));
    expect(actions.download).toHaveBeenCalledWith(onepager.diskPath, "onepager.html");
  });

  it("confirms a saved copy by its name, and says nothing after a cancelled dialog", async () => {
    const download = vi.fn().mockResolvedValueOnce(null).mockResolvedValue("onepager copy.html");
    render(
      <TurnCreatedFileCards mode="light" files={[onepager]} actions={cardActions({ download })} />
    );
    const save = screen.getByRole("button", { name: "Download onepager.html" });
    fireEvent.click(save);
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(save);
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain("onepager copy.html")
    );
  });

  it("shows a working-folder write in the Canvas and reveals it", () => {
    const actions = cardActions();
    render(<TurnCreatedFileCards mode="light" files={[report]} actions={actions} />);
    expect(screen.queryByRole("button", { name: "Browser report.pdf" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Download report.pdf" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open report.pdf" }));
    expect(actions.openInCanvas).toHaveBeenCalledWith(report.path);
    fireEvent.click(screen.getByRole("button", { name: "Show in Finder report.pdf" }));
    expect(actions.reveal).toHaveBeenCalledWith(report.diskPath);
    expect(screen.getByText("PDF · Desktop")).toBeTruthy();
  });

  const plan: TurnCreatedFile = {
    path: "/Users/me/Desktop/plan.pages",
    displayName: "plan.pages",
    kind: "unknown",
    diskPath: "/Users/me/Desktop/plan.pages",
    inUserFolder: true
  };

  it("opens a document the Canvas cannot show with the default app", () => {
    const actions = cardActions();
    render(<TurnCreatedFileCards mode="light" files={[plan]} actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: "Open plan.pages" }));
    expect(actions.openWithSystem).toHaveBeenCalledWith(plan.diskPath);
  });

  it("offers only the folder for a file that would run when opened", () => {
    const actions = cardActions();
    const script: TurnCreatedFile = {
      path: "/Users/me/Desktop/setup.bin",
      displayName: "setup.bin",
      kind: "unknown",
      diskPath: "/Users/me/Desktop/setup.bin",
      inUserFolder: true
    };
    render(<TurnCreatedFileCards mode="light" files={[script]} actions={actions} />);
    expect(screen.queryByRole("button", { name: "Open setup.bin" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show in Finder setup.bin" }));
    expect(actions.reveal).toHaveBeenCalledWith(script.diskPath);
  });

  it("says on the card when an action fails", async () => {
    const actions = cardActions({
      openWithSystem: vi.fn().mockRejectedValue(new Error("refused"))
    });
    render(<TurnCreatedFileCards mode="light" files={[plan]} actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: "Open plan.pages" }));
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("Couldn't open plan.pages.")
    );
  });

  it("offers Open in Design only for a listed page, and asks before opening", async () => {
    const open = vi.fn(async (): Promise<OpenInDesignOutcome> => ({ kind: "opened" }));
    const actions = cardActions({
      openInDesign: {
        port: { folders: [], open, createFolder: vi.fn(), openExisting: vi.fn() },
        sessionId: "s1"
      }
    });
    const { rerender } = render(
      <TurnCreatedFileCards mode="light" files={[onepager]} actions={actions} />
    );
    expect(screen.queryByRole("button", { name: "Open in Design onepager.html" })).toBeNull();
    rerender(
      <TurnCreatedFileCards
        mode="light"
        files={[{ ...onepager, canOpenInDesign: true }]}
        actions={actions}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Open in Design onepager.html" }));
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Open in Design" })
    );
    await waitFor(() =>
      expect(open).toHaveBeenCalledWith(
        { sessionId: "s1", ref: "skill_output/onepager.html", pageName: "onepager.html" },
        null,
        false
      )
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  describe("Export", () => {
    const listed = {
      sessionId: "s1",
      unit: "skill_output",
      modifiedAt: 1,
      pages: [
        {
          sessionId: "s1",
          ref: "skill_output/onepager.html",
          absolutePath: "/data/p/chats/s1/skill_output/onepager.html",
          modifiedAt: 1
        }
      ],
      exports: ["pdf", "html"] as DesignExportFormat[]
    };

    function shareActions(units: readonly DesignPreviewUnit[]) {
      const exportArtifact = vi.fn<DesignExportArtifact>(
        async () => "/Users/me/Desktop/onepager.pdf"
      );
      const open = vi.fn(async (): Promise<OpenInDesignOutcome> => ({ kind: "opened" }));
      const actions = cardActions({
        openInDesign: {
          port: { folders: [], open, createFolder: vi.fn(), openExisting: vi.fn() },
          sessionId: "s1"
        },
        share: {
          sessionId: "s1",
          connectionId: "c1",
          exportArtifact,
          listUnits: vi.fn(async () => units)
        }
      });
      return { actions, exportArtifact };
    }

    it("offers Save as file and Keep working in Mokun for a chat page the runtime lists", async () => {
      const { actions, exportArtifact } = shareActions([listed]);
      render(
        <TurnCreatedFileCards
          mode="light"
          files={[{ ...onepager, canOpenInDesign: true }]}
          actions={actions}
        />
      );
      fireEvent.click(await screen.findByRole("button", { name: "Export onepager.html" }));
      const menu = screen.getByRole("menu");
      expect(
        within(menu)
          .getAllByRole("menuitem")
          .map((row) => row.textContent)
      ).toEqual([
        expect.stringContaining("PDF"),
        expect.stringContaining("Single HTML file"),
        expect.stringContaining("Open in Design")
      ]);
      expect(within(menu).getByText("Save as file")).toBeTruthy();
      expect(within(menu).getByText("Keep working in Mokun")).toBeTruthy();
      // Export replaces Download and the separate Open in Design button.
      expect(screen.queryByRole("button", { name: "Download onepager.html" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Open in Design onepager.html" })).toBeNull();
      fireEvent.click(within(menu).getByRole("menuitem", { name: "PDF" }));
      await waitFor(() =>
        expect(exportArtifact).toHaveBeenCalledWith(
          "c1",
          "s1",
          "skill_output/onepager.html",
          "pdf",
          expect.anything()
        )
      );
    });

    it("keeps the plain Download for a page without export formats and for any other file", async () => {
      const { actions } = shareActions([]);
      render(<TurnCreatedFileCards mode="light" files={[onepager]} actions={actions} />);
      expect(screen.getByRole("button", { name: "Download onepager.html" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Export onepager.html" })).toBeNull();
    });
  });

  it("renders nothing without files", () => {
    const { container } = render(
      <TurnCreatedFileCards mode="light" files={[]} actions={cardActions()} />
    );
    expect(container.firstChild).toBeNull();
  });
});
