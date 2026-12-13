import SwiftUI

/// "‹ Landing › Pricing": where the shown page sits in its design. The design's name is the way out to the
/// board — a zoom out while a page is over the board, opening the board from the plain preview — and Esc does
/// the same from the page; the page's title is where you are.
struct DesignBoardPath: View {
    let project: ChatProject

    @Environment(DesignTabStore.self) private var store

    var body: some View {
        if store.offersBoardPath, let page = store.selectedPage {
            HStack(spacing: 6) {
                MokunToolbarLabelButton(title: .verbatim(project.name), systemImage: "chevron.left", help: "Show the board") {
                    if store.boardZoom.pageOverBoard {
                        store.boardZoom.leave()
                    } else {
                        store.isBoardOpen = true
                    }
                }
                MokunSymbolImage(name: "chevron.right", pointSize: MokunIconSize.tiny, weight: .semibold)
                    .foregroundStyle(MokunTheme.inkMuted)
                    .accessibilityHidden(true)
                Text(page.label)
                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                    .truncationMode(.tail)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 4)
            .accessibilityElement(children: .contain)
            .accessibilityLabel("Where you are")
        }
    }
}
