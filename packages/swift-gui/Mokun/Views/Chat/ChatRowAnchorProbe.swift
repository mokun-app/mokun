import AppKit
import SwiftUI

/// Zero-cost view in a mounted row's `.background`. It registers the row with
/// the scroll anchor registry and reports the row's measured height and every
/// frame change, so the registry can keep the clip stationary against it.
struct ChatRowAnchorProbe: NSViewRepresentable {
    let rowId: String
    let registry: ChatScrollAnchorRegistry

    func makeNSView(context: Context) -> ProbeView {
        let view = ProbeView(frame: .zero)
        view.configure(rowId: rowId, registry: registry)
        return view
    }

    func updateNSView(_ view: ProbeView, context: Context) {
        view.configure(rowId: rowId, registry: registry)
    }

    /// A background takes the row's size; an unsized view would measure zero.
    func sizeThatFits(_ proposal: ProposedViewSize, nsView: ProbeView, context: Context) -> CGSize? {
        proposal.replacingUnspecifiedDimensions(by: .zero)
    }

    final class ProbeView: NSView {
        private(set) var rowId = ""
        private weak var registry: ChatScrollAnchorRegistry?
        private var lastReportedHeight: CGFloat = 0
        nonisolated(unsafe) private var frameObserver: NSObjectProtocol?

        override init(frame frameRect: NSRect) {
            super.init(frame: frameRect)
            postsFrameChangedNotifications = true
            frameObserver = NotificationCenter.default.addObserver(
                forName: NSView.frameDidChangeNotification,
                object: self,
                queue: nil
            ) { [weak self] _ in
                MainActor.assumeIsolated { self?.layoutChanged() }
            }
        }

        required init?(coder: NSCoder) {
            fatalError("init(coder:) is not used")
        }

        deinit {
            if let frameObserver {
                NotificationCenter.default.removeObserver(frameObserver)
            }
        }

        override func hitTest(_ point: NSPoint) -> NSView? { nil }

        func configure(rowId newId: String, registry newRegistry: ChatScrollAnchorRegistry) {
            guard newId != rowId || newRegistry !== registry else { return }
            if window != nil {
                registry?.unregister(rowId: rowId, view: self)
            }
            rowId = newId
            registry = newRegistry
            lastReportedHeight = 0
            if window != nil {
                newRegistry.register(rowId: newId, view: self)
                layoutChanged()
            }
        }

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            guard let registry, !rowId.isEmpty else { return }
            if window == nil {
                registry.unregister(rowId: rowId, view: self)
            } else {
                registry.register(rowId: rowId, view: self)
                layoutChanged()
            }
        }

        override func layout() {
            super.layout()
            layoutChanged()
        }

        private func layoutChanged() {
            guard window != nil, let registry, !rowId.isEmpty else { return }
            let height = bounds.height
            if abs(height - lastReportedHeight) >= 0.5 {
                lastReportedHeight = height
                registry.noteRowHeight(rowId, height)
            }
            registry.noteLayoutChanged()
        }
    }
}
