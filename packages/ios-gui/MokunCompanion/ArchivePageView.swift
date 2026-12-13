import SwiftUI

/// Archived chats of every project, newest archived first. Restore is the full trailing swipe; Delete
/// asks first.
struct ArchivePageView: View {
    @EnvironmentObject private var api: CompanionAPI

    var body: some View {
        let archived = ChatsListLayout.archived(api.sessions)
        List {
            ForEach(archived) { ChatRow(session: $0, swipes: true) }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .companionGroundBackground()
        .overlay {
            if archived.isEmpty {
                CompanionEmptyState(
                    title: Text("No archived chats"), systemImage: "archivebox",
                    message: Text("Chats you archive show up here.")
                )
            }
        }
        .refreshable { await api.refreshSessions() }
        .navigationTitle("Archive")
        .navigationBarTitleDisplayMode(.large)
    }
}
