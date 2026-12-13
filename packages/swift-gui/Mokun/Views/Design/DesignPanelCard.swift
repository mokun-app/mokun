import SwiftUI

/// The chrome of a card over the page's top-trailing corner: a title, Close, and
/// the content. The chat Canvas's History and comment card use it.
struct DesignPanelCard<Content: View>: View {
    let title: String
    let onClose: () -> Void
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Text(title)
                    .font(MokunType.chrome(MokunType.label, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                    .truncationMode(.middle)
                Spacer(minLength: 0)
                MokunToolbarButton(systemImage: "xmark", help: "Close", size: MokunControlSize.miniIcon, action: onClose)
            }
            .padding(.horizontal, 10)
            .padding(.top, 8)
            content()
                .fixedSize(horizontal: false, vertical: true)
        }
        .designFloatingCard()
        .onExitCommand(perform: onClose)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(title)
    }
}

/// The comment form of a click in Comment mode: a card over the page's corner for the element that was
/// clicked, with no selection bar. A new click moves the form to its element and keeps the text typed so far.
struct DesignCommentPickCard: View {
    @Environment(DesignTabStore.self) private var store

    @State private var text = ""

    var body: some View {
        ZStack(alignment: .topTrailing) {
            if store.select.isCommentOnly, let anchor = store.comments.pending {
                DesignPanelCard(title: DesignElementName.plain(anchor.label), onClose: { store.select.endComment() }) {
                    DesignCommentForm(
                        comments: store.comments,
                        text: $text,
                        save: { await store.comments.add(text: $0) },
                        onSaved: { store.select.endComment() }
                    )
                    .padding(.horizontal, 10)
                    .padding(.bottom, 10)
                }
                .padding(12)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
        // A card closed with text in it does not hand that text to the next element.
        .onChange(of: store.comments.pending) { _, pending in
            if pending == nil { text = "" }
        }
    }
}

extension View {
    /// The card that floats over a Design page (the Canvas's panels and its selection card): panel surface, soft border, shadow.
    func designFloatingCard(width: CGFloat = 340) -> some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
        return frame(width: width, alignment: .leading)
            .background(MokunTheme.panelBackground, in: shape)
            .overlay(shape.stroke(MokunTheme.borderSoft, lineWidth: 1))
            .shadow(color: MokunTheme.shadowInk.opacity(MokunOpacity.tint), radius: 16, y: 6)
    }
}
