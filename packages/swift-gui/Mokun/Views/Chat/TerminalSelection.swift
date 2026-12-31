// Chat/TerminalSelection.swift
// The text selected in a terminal, and "Add to chat" beneath it: the selection
// becomes an attachment of the chat's composer, and nothing is sent.

import MokunGUIKit
import SwiftUI

@MainActor
@Observable
final class TerminalSelection {
    /// The selected text; nil for none, for only blanks, and while the mouse still picks it.
    private(set) var text: String?
    /// The terminal's uppermost visible row now; scrolling moves the button with the text.
    var topRow = 0
    /// The lower end of the drag, from the screen's top left.
    @ObservationIgnored var end: CGPoint?
    @ObservationIgnored var onAdded: () -> Void = {}
    private var anchor = CGPoint.zero
    private var rowHeight: CGFloat = 0
    private var shownAtRow = 0

    /// Just below the selection's last row.
    var place: CGPoint {
        CGPoint(x: anchor.x, y: anchor.y + CGFloat(shownAtRow - topRow) * rowHeight)
    }

    func show(_ selected: String?, rowHeight: CGFloat, topRow: Int) {
        let trimmed = selected?.replacing(/\s+$/, with: "") ?? ""
        guard !trimmed.isEmpty else { return clear() }
        self.rowHeight = rowHeight
        self.topRow = topRow
        shownAtRow = topRow
        if let end, rowHeight > 0 {
            anchor = CGPoint(x: end.x, y: ((end.y / rowHeight).rounded(.down) + 1) * rowHeight)
        } else {
            // Select All: the text ends at or below the last visible row.
            anchor = CGPoint(x: 0, y: CGFloat.greatestFiniteMagnitude)
        }
        text = trimmed
    }

    func clear() {
        text = nil
        end = nil
    }

    /// Hands the text to the composer as a file named after how much it holds.
    func addToChat() {
        guard let text else { return }
        NotificationCenter.default.post(name: .mokunAttachDroppedContent, object: Self.attachment(of: text))
        NotificationCenter.default.post(name: .mokunFocusChatComposer, object: nil)
        clear()
        onAdded()
    }

    static func attachment(of text: String) -> AttachmentImport {
        let lines = text.split(separator: "\n", omittingEmptySubsequences: false).count
        let label = String(localized: "Terminal, \(lines) lines")
        do {
            let file = try ChatAttachmentSupport.writePastedData(Data(text.utf8), fileExtension: "txt")
            return AttachmentImport(candidates: [.file(file, label: label, ownedTemporaryFile: file)])
        } catch {
            return AttachmentImport(errors: [String(localized: "Could not attach “\(label)”: \(error.localizedDescription)")])
        }
    }
}

struct TerminalSelectionButton: View {
    let selection: TerminalSelection

    var body: some View {
        if selection.text != nil {
            PlacedInside(at: selection.place) {
                Button("Add to chat") { selection.addToChat() }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                    .mokunElevation(.overlay)
            }
            .transition(.opacity)
        }
    }
}

/// Its one view at a point, moved back where it would leave the room.
private struct PlacedInside: Layout {
    let at: CGPoint
    private static let gap: CGFloat = 4

    init(at: CGPoint) { self.at = at }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        proposal.replacingUnspecifiedDimensions()
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard let child = subviews.first else { return }
        let size = child.sizeThatFits(.unspecified)
        let x = max(0, min(at.x, bounds.width - size.width))
        let y = max(0, min(at.y + Self.gap, bounds.height - size.height))
        child.place(at: CGPoint(x: bounds.minX + x, y: bounds.minY + y), proposal: .unspecified)
    }
}
