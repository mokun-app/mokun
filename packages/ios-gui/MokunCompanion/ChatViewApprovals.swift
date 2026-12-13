import SwiftUI

/// Full auto lets the agent run commands and edit files without asking. The first time a phone picks it
/// asks once; the answer is remembered on this device.
enum FullAutoConsent {
    static let storageKey = "fullAutoAcknowledged"

    /// Only a switch *to* full auto from another mode needs the confirmation, and only until it was given.
    static func needsConfirmation(picking mode: CompanionApprovalMode, current: CompanionApprovalMode?, acknowledged: Bool) -> Bool {
        mode == .fullAuto && current != .fullAuto && !acknowledged
    }
}

/// One file of a turn to put back as the checkpoint had it.
struct FileRevert: Equatable, Identifiable {
    let runId: String
    let path: String
    let displayName: String
    var id: String { runId + "|" + path }
}

/// What a rewind or an undo may say back: the runtime's refusal reason, or `no_reply`.
enum CheckpointReply {
    static func notice(forRefusal reason: String) -> String {
        reason == "no_reply"
            ? String(localized: "The \(HostKind.current.name) did not answer.")
            : String(localized: "Couldn't undo that (\(reason)).")
    }
}

/// The confirmations of the actions that change the workspace: full auto, rewinding the chat to a message
/// and undoing one file. Each names what will happen; none runs on the first tap.
struct ChatConfirmations: ViewModifier {
    @Binding var fullAuto: Bool
    @Binding var rewindRunId: String?
    @Binding var revert: FileRevert?
    let onFullAuto: () -> Void
    let onRewind: (String) -> Void
    let onRevert: (FileRevert) -> Void

    func body(content: Content) -> some View {
        content
            .confirmationDialog("Turn on full auto?", isPresented: $fullAuto, titleVisibility: .visible) {
                Button("Turn on full auto", role: .destructive, action: onFullAuto)
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("Mokun will run commands and edit files without asking you first.")
            }
            .confirmationDialog(
                "Restore to this message?", isPresented: Binding(get: { rewindRunId != nil }, set: { if !$0 { rewindRunId = nil } }),
                titleVisibility: .visible
            ) {
                Button("Restore", role: .destructive) { if let id = rewindRunId { onRewind(id) } }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("The files and the conversation go back to how they were before this message. Later changes are lost.")
            }
            .confirmationDialog(
                "Undo changes to this file?", isPresented: Binding(get: { revert != nil }, set: { if !$0 { revert = nil } }),
                titleVisibility: .visible
            ) {
                Button("Undo changes", role: .destructive) { if let file = revert { onRevert(file) } }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("\(revert?.displayName ?? "") goes back to how it was before this turn.")
            }
    }
}

extension ChatView {
    /// One line under the transcript when an answer did not simply work; a clean answer says nothing.
    func showApprovalOutcome(_ outcome: ApprovalOutcome) {
        switch outcome {
        case .answered: return
        case .stale: composerNotice = String(localized: "Already answered on your \(HostKind.current.name).")
        case .allowedOnlyOnce: composerNotice = String(localized: "Couldn't save that rule — allowed this once.")
        case .failed(let reason):
            Haptics.warning()
            composerNotice = reason == "no_reply"
                ? String(localized: "The \(HostKind.current.name) did not answer.")
                : String(localized: "Couldn't answer (\(reason)).")
        }
    }

    func confirmFullAuto() {
        fullAutoAcknowledged = true
        applyApprovalMode(.fullAuto)
    }

    func rewind(runId: String) {
        Haptics.warning()
        Task {
            if let refusal = await api.rewindToCheckpoint(runId: runId) {
                composerNotice = CheckpointReply.notice(forRefusal: refusal)
            }
        }
    }

    func revert(_ file: FileRevert) {
        Haptics.warning()
        Task {
            if let refusal = await api.revertCheckpointFile(runId: file.runId, path: file.path) {
                composerNotice = CheckpointReply.notice(forRefusal: refusal)
            }
        }
    }
}
