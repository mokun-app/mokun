import SwiftUI

extension Notification.Name {
    /// Starts an incognito chat in the Chat tab. Posted by the sidebar button, the palette and the File menu.
    static let mokunCreateIncognitoChat = Notification.Name("mokunCreateIncognitoChat")
}

/// Incognito chats start and end here. The runtime never saves one and deletes it when the user
/// leaves it for any other chat (`agent/session/incognito-sessions.ts`), so both ways go through `createSession`.
@MainActor
enum IncognitoChat {
    /// A new chat that is incognito (`true`) or an ordinary one (`false`), shown at once.
    static func open(incognito: Bool, apiService: MokunAPIService, appState: MokunAppState) async {
        do {
            let result = try await apiService.createSession(incognito: incognito)
            appState.navigationGuard.run {
                appState.dismissModal()
                appState.showChat()
                appState.selectedSessionId = result.sessionId
            }
            NotificationCenter.default.post(name: .mokunFocusChatComposer, object: nil)
        } catch {
            appState.showToast(String(localized: "Could not start chat — \(error.localizedDescription)"), isError: true)
        }
    }
}

/// The ghost button at the trailing edge of the "New chat" row.
struct NewIncognitoChatButton: View {
    static let size: CGFloat = 24
    /// Width the row's own trailing content leaves free for the button (its size plus the row's inset).
    static let slotWidth: CGFloat = size + 6

    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @State private var isHovered = false
    @State private var isStarting = false

    var body: some View {
        Button {
            isStarting = true
            Task {
                await IncognitoChat.open(incognito: true, apiService: apiService, appState: appState)
                isStarting = false
            }
        } label: {
            MokunSymbolImage(name: MokunSymbol.incognito, pointSize: MokunIconSize.inline, weight: .medium)
                .foregroundStyle(MokunTheme.inkMuted)
                .frame(width: Self.size, height: Self.size)
                .background(
                    RoundedRectangle(cornerRadius: SidebarMetrics.rowCornerRadius - 2, style: .continuous)
                        .fill(isHovered ? MokunTheme.panelMuted.opacity(MokunOpacity.nearSolid) : .clear)
                )
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(isStarting || !apiService.isConnected)
        .onHover { isHovered = $0 }
        .help("New incognito chat")
        .accessibilityLabel("New incognito chat")
    }
}

/// Shown above the transcript while the displayed chat is incognito, so it never reads as an ordinary
/// one. Clicking it leaves: the chat and its files are deleted, so it asks first.
struct IncognitoLeaveButton: View {
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @State private var asksToLeave = false
    @State private var isLeaving = false

    var body: some View {
        Button { asksToLeave = true } label: {
            MokunChip(tone: .accent, size: .compact, systemImage: MokunSymbol.incognito) {
                Text("Incognito · deleted when you leave")
                    .lineLimit(1)
            }
        }
        .buttonStyle(.plain)
        .disabled(isLeaving || !apiService.isConnected)
        .help("Leave incognito — this chat and its files are deleted")
        .accessibilityLabel("Incognito chat. Leave incognito")
        .mokunAlert("Leave incognito?", action: .sessionDelete, isPresented: $asksToLeave) {
            Button("Leave and delete", role: .destructive) { leave() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("This chat and its files are deleted.")
        }
    }

    private func leave() {
        isLeaving = true
        Task {
            await IncognitoChat.open(incognito: false, apiService: apiService, appState: appState)
            isLeaving = false
        }
    }
}
