import SwiftUI

/// How every page viewer opens (a design page, a chat's HTML page, a Quick Look file): full screen, closed only by
/// its own control. A page inside a sheet would hand its vertical scrolling to the sheet's pull-down dismissal, so
/// viewers never sit in one; they open as a cover over whatever sheet or page lists them, like the browser pane.
extension View {
    func pageViewerCover<Item: Identifiable & Hashable, Viewer: View>(
        item: Binding<Item?>, @ViewBuilder viewer: @escaping (Item) -> Viewer
    ) -> some View {
        fullScreenCover(item: item) { shown in
            NavigationStack {
                viewer(shown)
                    .toolbar { ToolbarItem(placement: .topBarLeading) { PageViewerCloseButton() } }
            }
            .tint(CompanionTheme.ink)
        }
    }
}

private struct PageViewerCloseButton: View {
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        Button {
            Haptics.selection()
            dismiss()
        } label: {
            Image(systemName: "xmark")
        }
        .accessibilityLabel("Close")
    }
}
