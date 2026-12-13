import SwiftUI

/// The job for Mokun on the shown page — Improve — as a suggestion chip above the design chat's composer
/// while its field is empty. It waits, with its reason, while an earlier version is shown, the page is
/// being written, or Mokun is already working.
struct DesignJobSuggestions: View {
    let store: DesignTabStore

    @Environment(MokunAPIService.self) private var apiService

    private var shownChat: String? { apiService.displayedSessionId }
    private var lock: String? { store.actionLock(running: apiService.currentState?.generating == true) }

    var body: some View {
        if store.shownPage != nil {
            let kind = DesignActionKind.improve
            Button { store.request(kind, shownChat: shownChat) } label: {
                MokunChip(systemImage: kind.systemImage) { Text(kind.label).lineLimit(1) }
                    .opacity(lock == nil ? 1 : MokunOpacity.dimmed)
            }
            .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.tile))
            .help(lock ?? kind.help)
            .disabled(lock != nil)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 4)
            .padding(.bottom, 8)
            .accessibilityLabel("Job for Mokun on this page: \(kind.label)")
        }
    }
}
