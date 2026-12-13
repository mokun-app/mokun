// Chat/ComposerLayoutBudget.swift
// How much of the window the composer's growing parts may take. The dock and
// the field share one scale so a tall field and a tall dock never push the
// transcript out of the window.

import CoreGraphics
import SwiftUI

enum ComposerLayoutBudget {
    /// Share of the window height the field grows to before it scrolls.
    static let fieldShare: CGFloat = 0.4
    /// Share the expanded editor may take.
    static let expandedFieldShare: CGFloat = 0.6
    /// Share the dock may take before it scrolls inside.
    static let dockShare: CGFloat = 0.4
    /// One line of text plus the editor's insets.
    static let fieldMinHeight: CGFloat = 40
    /// A window this short still gets a usable field.
    static let fieldFloor: CGFloat = 120
    /// Window height assumed while the chat has not reported one.
    static let fallbackWindowHeight: CGFloat = 800
    /// Content taller than this (about five lines) offers the expand toggle.
    static let expandToggleContentHeight: CGFloat = 112

    static func fieldMaxHeight(windowHeight: CGFloat, expanded: Bool) -> CGFloat {
        let share = expanded ? expandedFieldShare : fieldShare
        return max(fieldFloor, usable(windowHeight) * share)
    }

    static func dockMaxHeight(windowHeight: CGFloat) -> CGFloat {
        usable(windowHeight) * dockShare
    }

    /// The toggle stays while expanded so the editor can always be shrunk again.
    static func showsExpandToggle(contentHeight: CGFloat, expanded: Bool) -> Bool {
        expanded || contentHeight >= expandToggleContentHeight
    }

    private static func usable(_ windowHeight: CGFloat) -> CGFloat {
        windowHeight.isFinite && windowHeight > 0 ? windowHeight : fallbackWindowHeight
    }
}

extension EnvironmentValues {
    /// Height of the window area the chat column lives in; the composer sizes its
    /// field and dock as shares of it. Zero until the chat column reports one.
    @Entry var composerWindowHeight: CGFloat = 0

    /// Name of the coordinate space whose top edge bounds the room above the composer card; empty where the card
    /// has no such column (a start page), then the panels are not capped.
    @Entry var composerRoomSpace = ""
}

// The panels that float above the composer card (slash commands, agents, file mentions) take their natural
// height but never more than the room the chat column leaves above the card; their own scroll view takes the rest.

/// Clamps its one child to `maxHeight`: the child is first asked for its natural height, and only a taller one is
/// proposed the cap, which its flexible parts (a scroll view) give way to.
struct ClampedHeightLayout: Layout {
    var maxHeight: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let child = subviews.first else { return .zero }
        return fitted(child, width: proposal.width)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard let child = subviews.first else { return }
        let size = fitted(child, width: bounds.width)
        child.place(at: bounds.origin, proposal: ProposedViewSize(size))
    }

    private func fitted(_ child: LayoutSubview, width: CGFloat?) -> CGSize {
        let natural = child.sizeThatFits(ProposedViewSize(width: width, height: nil))
        guard natural.height > maxHeight else { return natural }
        return child.sizeThatFits(ProposedViewSize(width: width, height: max(0, maxHeight)))
    }
}

struct PanelHeightCap: ViewModifier {
    let room: CGFloat

    func body(content: Content) -> some View {
        ClampedHeightLayout(maxHeight: room.isFinite ? room : .greatestFiniteMagnitude) { content }
    }
}
