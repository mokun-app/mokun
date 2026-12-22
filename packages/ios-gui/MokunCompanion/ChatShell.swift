import SwiftUI
import UIKit

/// The pages that open over the main screen from the drawer.
enum ShellSheet: String, Identifiable {
    case settings, archive, automations, designs, library
    var id: String { rawValue }
}

/// What the screens inside the shell can ask of it. A screen outside the shell gets inert defaults.
struct ChatShellActions {
    var currentSessionId: String?
    var openChat: (SessionSummary) -> Void = { _ in }
    /// A new draft; the project is where it starts (nil: no project).
    var newChat: (DraftProject?) -> Void = { _ in }
    /// A new draft in a repo's code runtime.
    var newCodeChat: (CodeProject) -> Void = { _ in }
    var openDrawer: () -> Void = {}
    var present: (ShellSheet) -> Void = { _ in }
    /// The draft's first send created this chat: it replaces the draft.
    var adopt: (SessionSummary) -> Void = { _ in }
    /// The draft's chat was created to talk in: it replaces the draft and talk mode starts there.
    var adoptToTalk: (SessionSummary) -> Void = { _ in }
    /// Whether this chat was opened to talk in (consumed once).
    var takeTalk: (String) -> Bool = { _ in false }
    /// The draft picker's choice, with the composer to carry over to the new surface.
    var retargetDraft: (DraftDestination, DraftCarry) -> Void = { _, _ in }
    /// The composer a draft's previous surface left behind (consumed once).
    var takeCarry: (UUID) -> DraftCarry? = { _ in nil }
    /// What the draft picker offers.
    var picker = DraftPickerLayout(chatProjects: [], repos: [], moreRepos: [])
    var setDraftIncognito: (Bool) -> Void = { _ in }
    /// Leave the open incognito chat for a new draft; the shell asks first.
    var leaveChat: () -> Void = {}
}

private struct ChatShellKey: EnvironmentKey {
    static var defaultValue: ChatShellActions { ChatShellActions() }
}

extension EnvironmentValues {
    var chatShell: ChatShellActions {
        get { self[ChatShellKey.self] }
        set { self[ChatShellKey.self] = newValue }
    }
}

@MainActor
final class ChatShellModel: ObservableObject {
    @Published private(set) var target: ChatTarget = .draft(DraftChat())
    @Published var drawerOpen = false
    @Published var sheet: ShellSheet?
    /// A move away from an incognito chat waiting for the user's yes.
    @Published var pendingLeave: ChatTarget?
    private var carry: (draft: UUID, value: DraftCarry)?
    private var talkIn: String?

    func show(_ next: ChatTarget) {
        target = next
        drawerOpen = false
        sheet = nil
    }

    func showToTalk(_ session: SessionSummary) {
        talkIn = session.id
        show(.chat(session))
    }

    func takeTalk(in sessionId: String) -> Bool {
        defer { talkIn = nil }
        return talkIn == sessionId
    }

    func stash(_ value: DraftCarry, for draft: UUID) { carry = (draft, value) }

    func takeCarry(for draft: UUID) -> DraftCarry? {
        defer { carry = nil }
        return carry?.draft == draft ? carry?.value : nil
    }

    func editDraft(_ edit: (inout DraftChat) -> Void) {
        guard case .draft(var draft) = target else { return }
        edit(&draft)
        target = .draft(draft)
    }
}
