import SwiftUI

/// What a restore (whole checkpoint or one file) came to.
enum CheckpointRestoreOutcome: Equatable {
    case done
    /// Nothing was touched: something other than this chat wrote these files since.
    case asksAbout([String])
    case failed(String)

    static func parse(_ raw: Any?, fallback: String) -> CheckpointRestoreOutcome {
        guard let failure = ChatActionOutcome.failureMessage(raw: raw, fallback: fallback) else { return .done }
        let files = (raw as? [String: Any])?["changedFiles"] as? [String] ?? []
        return files.isEmpty ? .failed(failure) : .asksAbout(files)
    }
}

/// What a restore would put back, asked before the question to the user.
struct RewindPreview: Equatable {
    let files: [String]
    /// Those of `files` a commit changed since.
    let committed: [String]
    let undoable: Bool

    init?(wire raw: Any?) {
        guard let wire = raw as? [String: Any], let files = wire["files"] as? [String] else { return nil }
        self.files = files
        committed = wire["committed"] as? [String] ?? []
        undoable = wire["undoable"] as? Bool == true
    }

    /// The restore question; without a preview it says only what a restore does.
    static func question(_ preview: RewindPreview?) -> String {
        let effect = String(localized: "Project files return to their state before this message, and the conversation rewinds to this point. Later checkpoints are undone too.")
        guard let preview else { return effect }
        let uncommitted = preview.files.filter { !preview.committed.contains($0) }
        var files: [String] = []
        if preview.files.isEmpty {
            files.append(String(localized: "This chat has changed no project files since this message."))
        }
        if !uncommitted.isEmpty {
            files.append(ChangedFilesList.text(uncommitted, intro: String(localized: "Files that change:")))
        }
        if !preview.committed.isEmpty {
            files.append(ChangedFilesList.text(
                preview.committed,
                intro: String(localized: "Files that change although they were committed since. The commits stay, and the older versions show up as uncommitted changes:")
            ))
        }
        let wayBack = preview.undoable
            ? String(localized: "You can undo this until you send the next message.")
            : String(localized: "This cannot be undone.")
        return ([effect] + files + [wayBack]).joined(separator: "\n\n")
    }
}

/// The user's answer to `CheckpointRestoreOutcome.asksAbout`.
enum ChangedFilesAnswer: String {
    case overwrite, keep
}

extension MokunAPIService {
    /// Rewinds project files and the conversation to before the message that started `runId`; its text
    /// goes back into the composer.
    func restoreCheckpoint(runId: String, onChanged: ChangedFilesAnswer? = nil) async -> CheckpointRestoreOutcome {
        let chat = displayedSessionId
        return await restore(
            method: "rewindTo",
            params: ["runId": runId],
            onChanged: onChanged,
            fallback: String(localized: "The checkpoint could not be restored.")
        ) { answer in
            guard let chat, let draft = answer["draft"] as? String else { return }
            ComposerUnsentInbox.shared.leave(for: chat, text: draft, uploaded: [])
        }
    }

    /// Nil when the runtime did not say; the restore can still be asked for.
    func previewRewind(runId: String) async -> RewindPreview? {
        RewindPreview(wire: try? await performActionRaw(method: "previewRewind", params: ["runId": runId]))
    }

    /// Takes the last restore back, files and conversation.
    /// The message is in the chat again, so the composer lets it go.
    func undoRewind(onChanged: ChangedFilesAnswer? = nil) async -> CheckpointRestoreOutcome {
        let chat = displayedSessionId
        return await restore(
            method: "undoRewind",
            params: [:],
            onChanged: onChanged,
            fallback: String(localized: "The restore could not be undone.")
        ) { answer in
            guard let chat, let draft = answer["draft"] as? String else { return }
            ComposerUnsentInbox.shared.withdraw(from: chat, text: draft)
        }
    }

    /// Undoes one file of a run; the rest of the turn and the conversation stay.
    func undoCheckpointFile(
        runId: String, path: String, onChanged: ChangedFilesAnswer? = nil
    ) async -> CheckpointRestoreOutcome {
        await restore(
            method: "revertCheckpointFile",
            params: ["runId": runId, "path": path],
            onChanged: onChanged,
            fallback: String(localized: "The change could not be undone.")
        )
    }

    /// Puts an undone file back to what the undo replaced.
    func redoCheckpointFile(
        runId: String, path: String, onChanged: ChangedFilesAnswer? = nil
    ) async -> CheckpointRestoreOutcome {
        await restore(
            method: "revertCheckpointFile",
            params: ["runId": runId, "path": path, "redo": true],
            onChanged: onChanged,
            fallback: String(localized: "The change could not be redone.")
        )
    }

    /// The files of a run whose change is no longer on disk; nil when the runtime did not say.
    func undoneCheckpointFiles(runId: String) async -> UndoneRunFiles? {
        let raw = try? await performActionRaw(method: "undoneCheckpointFiles", params: ["runId": runId])
        guard let answer = raw as? [String: Any], let paths = answer["paths"] as? [String] else { return nil }
        return UndoneRunFiles(
            paths: Set(paths),
            discarded: Set(answer["discarded"] as? [String] ?? []),
            stashed: Set(answer["stashed"] as? [String] ?? [])
        )
    }

    private func restore(
        method: String, params: [String: Any], onChanged: ChangedFilesAnswer?, fallback: String,
        onDone: ([String: Any]) -> Void = { _ in }
    ) async -> CheckpointRestoreOutcome {
        var params = params
        params["onChanged"] = onChanged?.rawValue
        do {
            let raw = try await performActionRaw(method: method, params: params)
            let outcome = CheckpointRestoreOutcome.parse(raw, fallback: fallback)
            if outcome == .done, let answer = raw as? [String: Any] { onDone(answer) }
            return outcome
        } catch {
            return .failed(error.localizedDescription)
        }
    }
}

extension View {
    /// Asks before a restore overwrites `files`; nil files = nothing to ask. `offersKeep` when the
    /// restore covers other files too, so sparing these still does something.
    func changedFilesAlert(
        files: Binding<[String]?>,
        offersKeep: Bool,
        answer: @escaping (ChangedFilesAnswer) -> Void
    ) -> some View {
        mokunAlert(
            "Overwrite newer changes?", action: .messageRestore,
            isPresented: Binding(get: { files.wrappedValue != nil }, set: { if !$0 { files.wrappedValue = nil } }),
            presenting: files.wrappedValue
        ) { _ in
            if offersKeep {
                Button("Keep changes") { answer(.keep) }
            }
            Button("Overwrite", role: .destructive) { answer(.overwrite) }
            Button("Cancel", role: .cancel) {}
        } message: { names in
            Text(ChangedFilesList.text(names, intro: String(localized: "Changed outside this chat since its last edit:")))
        }
    }
}

enum ChangedFilesList {
    /// Names a dialog lists before it counts the rest.
    static let limit = 6

    static func text(_ files: [String], intro: String) -> String {
        let rest = files.count - limit
        let more = rest > 0 ? [String(localized: "and \(rest) more")] : []
        return ([intro, ""] + files.prefix(limit) + more).joined(separator: "\n")
    }
}

extension ChatTimelineItem {
    /// A chat restored to before its first message holds only this notice; the start page would hide its "Undo".
    var offersUndoRestore: Bool {
        guard case .system(let message) = self else { return false }
        return message.offers(.undoRewind, generating: false)
    }
}

/// "Undo" under a restored checkpoint's notice, until the next message.
struct UndoRestoreButton: View {
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @State private var isUndoing = false
    @State private var changedFiles: [String]?

    var body: some View {
        Button("Undo") { undo() }
            .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            .disabled(isUndoing)
            .help("Bring back the files and messages this restore took away")
            .changedFilesAlert(files: $changedFiles, offersKeep: false) { undo(onChanged: $0) }
    }

    private func undo(onChanged: ChangedFilesAnswer? = nil) {
        isUndoing = true
        Task {
            let outcome = await apiService.undoRewind(onChanged: onChanged)
            isUndoing = false
            switch outcome {
            case .done: break
            case .asksAbout(let files): changedFiles = files
            case .failed(let reason): appState.showToast(reason, isError: true)
            }
        }
    }
}
