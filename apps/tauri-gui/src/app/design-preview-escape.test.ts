import { describe, expect, it, vi } from "vitest";
import {
  closeInnermostLayer,
  escapeFromFrame,
  type DesignPreviewLayers
} from "./design-preview-escape.js";

function layers(overrides: Partial<DesignPreviewLayers> = {}): DesignPreviewLayers {
  return {
    present: { presenting: false, presenter: false, stop: vi.fn(), setPresenter: vi.fn() },
    board: { open: false, zoomed: false, close: vi.fn(), leaveZoom: vi.fn() },
    select: { escape: vi.fn(() => false) },
    panel: { leaveSideTab: vi.fn(() => false) },
    ...overrides
  };
}

describe("closeInnermostLayer", () => {
  it("leaves the presenter view before it ends the presentation", () => {
    const state = layers({
      present: { presenting: true, presenter: true, stop: vi.fn(), setPresenter: vi.fn() }
    });
    expect(closeInnermostLayer(state)).toBe(true);
    expect(state.present.setPresenter).toHaveBeenCalledWith(false);
    expect(state.present.stop).not.toHaveBeenCalled();

    const plain = layers({
      present: { presenting: true, presenter: false, stop: vi.fn(), setPresenter: vi.fn() }
    });
    expect(closeInnermostLayer(plain)).toBe(true);
    expect(plain.present.stop).toHaveBeenCalled();
    expect(plain.present.setPresenter).not.toHaveBeenCalled();
  });

  it("closes the board, then a shown Comments or History view, and leaves the key when nothing is open", () => {
    const board = layers({
      board: { open: true, zoomed: false, close: vi.fn(), leaveZoom: vi.fn() }
    });
    expect(closeInnermostLayer(board)).toBe(true);
    expect(board.board.close).toHaveBeenCalled();

    const panel = layers({ panel: { leaveSideTab: vi.fn(() => true) } });
    expect(closeInnermostLayer(panel)).toBe(true);
    expect(panel.panel.leaveSideTab).toHaveBeenCalled();
    expect(closeInnermostLayer(layers())).toBe(false);
  });
});

describe("closeInnermostLayer over the board", () => {
  const zoomed = (over: Partial<DesignPreviewLayers> = {}) =>
    layers({
      board: { open: true, zoomed: true, close: vi.fn(), leaveZoom: vi.fn() },
      ...over
    });

  it("takes the page's own layers off before it zooms out, and zooms out before it closes the board", () => {
    const withPanel = zoomed({ panel: { leaveSideTab: vi.fn(() => true) } });
    expect(closeInnermostLayer(withPanel)).toBe(true);
    expect(withPanel.board.leaveZoom).not.toHaveBeenCalled();

    const withSelection = zoomed({ select: { escape: vi.fn(() => true) } });
    expect(closeInnermostLayer(withSelection)).toBe(true);
    expect(withSelection.board.leaveZoom).not.toHaveBeenCalled();

    const bare = zoomed();
    expect(closeInnermostLayer(bare)).toBe(true);
    expect(bare.board.leaveZoom).toHaveBeenCalledOnce();
    expect(bare.board.close).not.toHaveBeenCalled();
  });

  it("leaves Present before any other layer", () => {
    const presenting = zoomed({
      present: { presenting: true, presenter: false, stop: vi.fn(), setPresenter: vi.fn() }
    });
    closeInnermostLayer(presenting);
    expect(presenting.present.stop).toHaveBeenCalled();
    expect(presenting.board.leaveZoom).not.toHaveBeenCalled();
  });
});

describe("escapeFromFrame", () => {
  it("closes a layer and keeps the expanded state, else leaves expanded, else does nothing", () => {
    const leave = vi.fn();
    const open = layers({
      board: { open: true, zoomed: false, close: vi.fn(), leaveZoom: vi.fn() }
    });
    escapeFromFrame(open, true, leave);
    expect(open.board.close).toHaveBeenCalled();
    expect(leave).not.toHaveBeenCalled();
    escapeFromFrame(layers(), true, leave);
    expect(leave).toHaveBeenCalledOnce();
    escapeFromFrame(layers(), false, leave);
    expect(leave).toHaveBeenCalledOnce();
  });
});
