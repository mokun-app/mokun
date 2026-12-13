import MokunGUIKit
import SwiftUI

/// The kind chips with their counts (All · In project · Only in a chat · In context), the type menu and the chat
/// the list is limited to.
struct LibraryFilterRow: View {
    let store: ProjectLibraryStore
    /// The All chip repeats the number of files the page already shows (the project home's Files tab) when false.
    var showsAllCount = true

    var body: some View {
        let counts = store.counts
        HStack(spacing: 8) {
            ForEach(ProjectFilesFilter.visible(counts: counts, selected: store.kind)) { filter in
                DesignChoiceChip(
                    title: filter == .all && !showsAllCount ? filter.title : "\(filter.title) \(counts.count(filter).formatted())",
                    isSelected: store.kind == filter && !store.showsDeleted
                ) {
                    store.kind = filter
                    store.showsDeleted = false
                }
                .fixedSize()
            }
            if !store.showsDeleted { typeMenu }
            if let sessionId = store.sessionFilter {
                MokunChip(isSelected: true, onRemove: { store.sessionFilter = nil }, removeLabel: "Show all chats") {
                    Text("Files of “\(chatTitle(sessionId))”")
                }
            }
        }
    }

    private func chatTitle(_ sessionId: String) -> String {
        store.entries.first { $0.sessionId == sessionId }?.sessionTitle ?? String(localized: "Untitled chat")
    }

    @ViewBuilder
    private func typeRow(_ title: String, isSelected: Bool, action: @escaping () -> Void) -> some View {
        if isSelected {
            Button(action: action) { Label(title, systemImage: "checkmark") }
        } else {
            Button(title, action: action)
        }
    }

    @ViewBuilder
    private var typeMenu: some View {
        let categories = LibraryCatalog.categories(in: store.scopedEntries)
        if categories.count > 1 {
            MokunMenuButton {
                typeRow(String(localized: "All types"), isSelected: store.category == nil) { store.category = nil }
                ForEach(categories) { category in
                    typeRow(category.title, isSelected: store.category == category) { store.category = category }
                }
            } label: {
                MokunChip(systemImage: "line.3.horizontal.decrease", isSelected: store.category != nil) {
                    Text(store.category?.title ?? String(localized: "All types"))
                }
            }
            .help("Filter by type")
        }
    }
}
