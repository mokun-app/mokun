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

/// The user's answer to `CheckpointRestoreOutcome.asksAbout`.
enum ChangedFilesAnswer: String {
    case overwrite, keep
}

extension MokunAPIService {
    /// Rewinds project files and the conversation to before the message that started `runId`.
    func restoreCheckpoint(runId: String, onChanged: ChangedFilesAnswer? = nil) async -> CheckpointRestoreOutcome {
        await restore(
            method: "rewindTo",
            params: ["runId": runId],
            onChanged: onChanged,
            fallback: String(localized: "The checkpoint could not be restored.")
        )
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

    private func restore(
        method: String, params: [String: String], onChanged: ChangedFilesAnswer?, fallback: String
    ) async -> CheckpointRestoreOutcome {
        var params = params
        params["onChanged"] = onChanged?.rawValue
        do {
            return .parse(try await performActionRaw(method: method, params: params), fallback: fallback)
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
            Text(ChangedFilesList.text(names))
        }
    }
}

enum ChangedFilesList {
    /// Names a dialog lists before it counts the rest.
    static let limit = 6

    static func text(_ files: [String]) -> String {
        let rest = files.count - limit
        let more = rest > 0 ? [String(localized: "and \(rest) more")] : []
        let intro = String(localized: "Changed outside this chat since its last edit:")
        return ([intro, ""] + files.prefix(limit) + more).joined(separator: "\n")
    }
}
