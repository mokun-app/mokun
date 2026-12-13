import AppKit
import SwiftUI

let maxUserRenderedLength = 12_000
let maxAssistantRenderedLength = 20_000

/// AppKit twin of `MokunIconButtonStyle` for the message footer: it accepts
/// the first click in an inactive window (SwiftUI buttons do not), and draws
/// the same borderless look — muted glyph, soft fill only on hover / press,
/// accent tint while `isActive`.
struct FirstMouseIconButton: NSViewRepresentable {
    let systemImage: String
    let toolTip: String
    let isActive: Bool
    var pointSize: CGFloat = MokunIconSize.control
    var weight: NSFont.Weight = .semibold
    let action: () -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(action: action)
    }

    func makeNSView(context: Context) -> AcceptingFirstMouseButton {
        let button = AcceptingFirstMouseButton()
        button.isBordered = false
        button.bezelStyle = .regularSquare
        button.imagePosition = .imageOnly
        button.target = context.coordinator
        button.action = #selector(Coordinator.invokeAction)
        button.wantsLayer = true
        button.layer?.cornerRadius = MokunRadius.toolbarButton
        button.layer?.cornerCurve = .continuous
        return button
    }

    func updateNSView(_ button: AcceptingFirstMouseButton, context: Context) {
        context.coordinator.action = action
        let config = NSImage.SymbolConfiguration(pointSize: pointSize, weight: weight)
        let image = NSImage(systemSymbolName: systemImage, accessibilityDescription: toolTip)?
            .withSymbolConfiguration(config)
        image?.isTemplate = true
        button.image = image
        button.toolTip = toolTip
        button.isActive = isActive
    }

    final class Coordinator: NSObject {
        var action: () -> Void

        init(action: @escaping () -> Void) {
            self.action = action
        }

        @objc func invokeAction() {
            action()
        }
    }

    final class AcceptingFirstMouseButton: NSButton {
        var isActive = false {
            didSet { if oldValue != isActive { applyChrome() } }
        }
        private var isHovered = false {
            didSet { if oldValue != isHovered { applyChrome() } }
        }
        private var hoverArea: NSTrackingArea?

        override func acceptsFirstMouse(for event: NSEvent?) -> Bool {
            true
        }

        override func updateTrackingAreas() {
            super.updateTrackingAreas()
            if let hoverArea { removeTrackingArea(hoverArea) }
            let area = NSTrackingArea(
                rect: .zero,
                options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect],
                owner: self
            )
            addTrackingArea(area)
            hoverArea = area
        }

        override func mouseEntered(with event: NSEvent) {
            isHovered = isEnabled
        }

        override func mouseExited(with event: NSEvent) {
            isHovered = false
        }

        override func highlight(_ flag: Bool) {
            super.highlight(flag)
            applyChrome()
        }

        override func viewDidChangeEffectiveAppearance() {
            super.viewDidChangeEffectiveAppearance()
            applyChrome()
        }

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            applyChrome()
        }

        /// Same fills as `MokunIconButtonStyle`; resolved under the view's
        /// own appearance so the dynamic theme colors pick light / dark.
        private func applyChrome() {
            let pressed = isHighlighted
            effectiveAppearance.performAsCurrentDrawingAppearance {
                contentTintColor = isActive ? MokunTheme.nsAccent : NSColor(MokunTheme.inkMuted)
                let fill: NSColor
                if isActive {
                    fill = MokunTheme.nsAccent.withAlphaComponent(pressed ? 0.2 : 0.12)
                } else if pressed {
                    fill = NSColor(MokunTheme.panelMuted).withAlphaComponent(0.95)
                } else if isHovered {
                    fill = NSColor(MokunTheme.panelMuted).withAlphaComponent(0.75)
                } else {
                    fill = .clear
                }
                layer?.backgroundColor = fill.cgColor
            }
        }
    }
}
