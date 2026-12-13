import MokunGUIKit
import SwiftUI

/// The runtime's question sheet. A chat shows only its own asks; a background chat's ask is a badge in the
/// list. The tool-permission ask is an inline card in the transcript (`ApprovalCard`).
struct ChatAsksModifier: ViewModifier {
    let permission: PendingPermission?
    let userInput: PendingUserInput?
    @EnvironmentObject var api: CompanionAPI
    /// An answer is on its way to the Mac; a second tap would answer twice.
    @State private var answering = false
    @State private var failure: String?

    /// The sheet is shown by the ask itself: it closes when the runtime stops asking.
    private struct Ask: Identifiable {
        let request: PendingUserInput
        var id: String { request.id ?? "user-input" }
    }

    func body(content: Content) -> some View {
        content
            // Waits for the permission card so a simultaneous pair resolves in order.
            .sheet(item: Binding(get: { shownAsk }, set: { _ in })) { ask in
                UserInputSheet(
                    request: ask.request, busy: answering, failure: failure,
                    onSubmit: { submission, move in answer(ask.request, submission: submission, move: move) },
                    onBack: { answer(ask.request, submission: nil, back: true) },
                    onCancel: { answer(ask.request, submission: nil, cancelled: true) }
                )
                .presentationDetents([.medium, .large])
                .interactiveDismissDisabled()
            }
            .onChange(of: userInput?.id) { _, _ in failure = nil }
    }

    private var shownAsk: Ask? {
        guard permission == nil, let userInput else { return nil }
        return Ask(request: userInput)
    }

    private func answer(
        _ request: PendingUserInput, submission: UserInputSubmission?, cancelled: Bool = false,
        move: UserInputMove? = nil, back: Bool = false
    ) {
        guard !answering else { return }
        answering = true
        failure = nil
        if cancelled { Haptics.warning() } else if back { Haptics.selection() } else { Haptics.send() }
        Task {
            await api.resolveUserInput(
                id: request.id, submission: submission, cancelled: cancelled, move: move, back: back)
            answering = false
            if UserInputOutcome.didNotGoThrough(before: request, after: api.state.pendingUserInput) {
                Haptics.warning()
                failure = String(localized: "Your answer didn't reach the \(HostKind.current.name). Try again.")
            }
        }
    }
}
