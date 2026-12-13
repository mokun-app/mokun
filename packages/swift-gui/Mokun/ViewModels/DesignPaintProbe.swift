// DesignPaintProbe.swift
// Whether the page in the preview's web view has painted anything a reader
// would see. A finished load is not enough: a page whose script still builds
// its body, or whose first style has not applied, is a white rectangle. The
// preview holds the previous picture (or the drawing desk) until this says
// yes. Tauri mirrors the rule.

import AppKit
import Foundation
import Observation

/// What the page reported about its own document.
struct DesignPaintReport: Equatable {
    /// `document.readyState`.
    let state: String
    /// Elements with a box, shown and not transparent (counted up to `DesignPaintProbe.visibleCap`).
    let visible: Int
    /// Characters of the body's rendered text.
    let text: Int

    init(state: String, visible: Int, text: Int) {
        self.state = state
        self.visible = visible
        self.text = text
    }

    /// The probe script's result; nil for anything else.
    init?(_ value: Any?) {
        guard let dictionary = value as? [String: Any], let state = dictionary["state"] as? String,
              let visible = dictionary["visible"] as? Int, let text = dictionary["text"] as? Int else { return nil }
        self.init(state: state, visible: visible, text: text)
    }
}

enum DesignPaintProbe {
    /// The probe stops counting here: more than a few elements settles it.
    static let visibleCap = 3
    /// How often a page that has not painted yet is asked again.
    static let pollInterval: TimeInterval = 0.12
    /// A page that never shows anything (an empty one) is revealed after this long; waiting longer would hold the picture forever.
    static let budget: TimeInterval = 4

    /// Painted: loaded past `loading` and something is visible or written.
    static func isPainted(_ report: DesignPaintReport) -> Bool {
        report.state != "loading" && (report.visible > 0 || report.text > 0)
    }

    /// Runs in the page after two animation frames (a hidden window never gets them, so a timer stands in)
    /// and answers a `DesignPaintReport` as a dictionary.
    static let script = """
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 200);
      requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(timer); resolve(); }));
    });
    const body = document.body;
    if (!body) return { state: document.readyState, visible: 0, text: 0 };
    const skipped = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'TEMPLATE', 'NOSCRIPT', 'BR', 'TITLE', 'HEAD']);
    let visible = 0;
    const all = body.querySelectorAll('*');
    for (let index = 0; index < all.length && index < 2000 && visible < \(visibleCap); index++) {
      const element = all[index];
      if (skipped.has(element.tagName)) continue;
      const box = element.getBoundingClientRect();
      if (box.width < 1 || box.height < 1) continue;
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
      visible += 1;
    }
    return { state: document.readyState, visible, text: (body.innerText || '').trim().length };
    """
}

/// What the preview shows over its web view while a load has not painted: the drawing desk before any page
/// has, else the picture of the page being replaced (`keepsFrame`; thumbnails skip it). One load at a time,
/// told apart by the host's load `revision`.
@MainActor
@Observable
final class DesignPaintGate {
    /// A document has painted since the last reset: the placeholder steps aside for good.
    private(set) var hasPainted = false
    /// The document the web view holds has painted; false from the start of each load.
    private(set) var isPainted = false
    /// The last painted page, held until the document replacing it has painted.
    private(set) var frame: NSImage?
    @ObservationIgnored let keepsFrame: Bool
    @ObservationIgnored private var watch: Task<Void, Never>?

    init(keepsFrame: Bool) {
        self.keepsFrame = keepsFrame
    }

    /// A load starts (`revision`). A painted page is about to go: its picture is taken first. A load that replaces
    /// one not painted yet keeps the picture already held, since a snapshot of it would be blank.
    func begin(revision: Int, transport: DesignPreviewTransport?, isCurrent: @escaping @MainActor (Int) -> Bool) {
        watch?.cancel()
        watch = nil
        let wasPainted = isPainted
        isPainted = false
        guard keepsFrame, wasPainted, let transport else { return }
        Task { [weak self] in
            let image = await transport.snapshot()
            guard let self, isCurrent(revision), !isPainted, let image else { return }
            frame = image
        }
    }

    /// The load finished: polls the page until it reports visible content, then lifts the held picture. A page that
    /// shows nothing for `DesignPaintProbe.budget` is revealed anyway. The agent's `ready` (its replay of scroll
    /// position and selection) comes first, so the picture never lifts onto a page that still jumps.
    func finish(
        revision: Int, transport: DesignPreviewTransport?, isReady: @escaping @MainActor () -> Bool,
        isCurrent: @escaping @MainActor (Int) -> Bool
    ) {
        watch?.cancel()
        guard let transport else { return paint() }
        watch = Task { [weak self] in
            let deadline = Date().addingTimeInterval(DesignPaintProbe.budget)
            while !Task.isCancelled, Date() < deadline {
                if isReady() {
                    let report = await transport.paintReport()
                    if report.map(DesignPaintProbe.isPainted) ?? true { break }
                }
                try? await Task.sleep(for: .seconds(DesignPaintProbe.pollInterval))
            }
            guard !Task.isCancelled, let self, isCurrent(revision) else { return }
            paint()
        }
    }

    /// The load failed: the held picture no longer stands for anything.
    func fail() {
        watch?.cancel()
        frame = nil
    }

    func reset() {
        watch?.cancel()
        watch = nil
        frame = nil
        isPainted = false
        hasPainted = false
    }

    private func paint() {
        isPainted = true
        hasPainted = true
        frame = nil
        watch = nil
    }
}
