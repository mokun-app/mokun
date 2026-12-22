import SwiftUI
import UIKit

/// Hosts what a chat's links open: the browser pane sheet (the step card's "show in the browser pane",
/// links to this chat's dev servers) and the file preview (file links in answers, changed files —
/// resolved against `fileBase`, `ChatFileLink.chatBase`). Other links keep the system's way.
///
/// A sheet over the chat needs a host of its own (`ChatSheetLinkHost`): while it is up, the chat below
/// cannot present anything.
struct ChatLinkHost: ViewModifier {
    let sessionId: String
    let fileBase: String
    @Binding var isPresented: Bool
    @EnvironmentObject private var api: CompanionAPI
    @State private var request: BrowserPaneRequest?
    @State private var openedFile: ArtifactEntry?

    func body(content: Content) -> some View {
        content
            .environment(\.showInBrowserPane) { target in
                request = target.map { .show($0) }
                isPresented = true
            }
            .environment(\.chatFileContext, api.chatFileContext(sessionId: sessionId, base: fileBase))
            .environment(\.openURL, OpenURLAction { url in
                if let ref = ChatFileLink.ref(for: url, base: fileBase) {
                    openedFile = ArtifactEntry(ref: ref)
                    return .handled
                }
                guard ChatLinkRoute.isWebLink(url) else { return .systemAction }
                Task { await route(url) }
                return .handled
            })
            .fullScreenCover(isPresented: $isPresented, onDismiss: { request = nil }) {
                BrowserPaneView(sessionId: sessionId, request: request)
                    .environmentObject(api)
            }
            .pageViewerCover(item: $openedFile) { ArtifactDetailView(sessionId: sessionId, entry: $0) }
    }

    private func route(_ url: URL) async {
        let isDev = await api.isBrowserPaneDevOrigin(url, sessionId: sessionId)
        switch ChatLinkRoute.decide(url: url, isDevOrigin: isDev) {
        case .openInPane(let address):
            request = .navigate(address)
            isPresented = true
        case .system:
            await UIApplication.shared.open(url)
        }
    }
}

/// `ChatLinkHost` for a sheet over the chat.
struct ChatSheetLinkHost: ViewModifier {
    let sessionId: String
    let fileBase: String
    @State private var showsBrowser = false

    func body(content: Content) -> some View {
        content.modifier(ChatLinkHost(sessionId: sessionId, fileBase: fileBase, isPresented: $showsBrowser))
    }
}
