import Foundation
import Observation

/// The runtime port that names a project's working folder. Injected so the model is testable without IPC.
@MainActor
protocol ProjectWorkingFolderSetting: AnyObject {
    func setChatProjectWorkingFolder(id: String, path: String?) async throws -> MokunAPIService.SetChatWorkingFolderResult
}

extension MokunAPIService: ProjectWorkingFolderSetting {}

/// The Working folder row of a project home's Settings › General: choosing a folder asks the index plan's
/// confirmation first (the folder starts indexing like a chat's own does), then the runtime validates and
/// stores it; clearing is one call. A refusal is shown in the runtime's own words until the next change.
@MainActor
@Observable
final class ProjectWorkingFolderModel {
    enum Outcome: Equatable {
        case set
        case cleared
        /// The person declined the index confirmation: nothing was sent.
        case declined
        /// A change is already in flight.
        case busy
        /// The runtime refused, in its words (or a transport failure's).
        case refused(String)
    }

    private(set) var isWorking = false
    /// The last refusal; cleared when a change lands or a new attempt starts.
    private(set) var refusal: String?

    /// `confirm` asks before the folder is indexed (nil result of the plan never blocks it); `refresh` re-reads the
    /// project records so the row follows the runtime's answer.
    @discardableResult
    func choose(
        _ url: URL,
        projectId: String,
        port: ProjectWorkingFolderSetting,
        confirm: @MainActor (String) async -> Bool,
        refresh: @MainActor () async -> Void
    ) async -> Outcome {
        guard !isWorking else { return .busy }
        let path = url.standardizedFileURL.path
        refusal = nil
        guard await confirm(path) else { return .declined }
        return await send(path, projectId: projectId, port: port, refresh: refresh, landed: .set)
    }

    @discardableResult
    func clear(
        projectId: String,
        port: ProjectWorkingFolderSetting,
        refresh: @MainActor () async -> Void
    ) async -> Outcome {
        guard !isWorking else { return .busy }
        refusal = nil
        return await send(nil, projectId: projectId, port: port, refresh: refresh, landed: .cleared)
    }

    private func send(
        _ path: String?,
        projectId: String,
        port: ProjectWorkingFolderSetting,
        refresh: @MainActor () async -> Void,
        landed: Outcome
    ) async -> Outcome {
        isWorking = true
        defer { isWorking = false }
        do {
            let result = try await port.setChatProjectWorkingFolder(id: projectId, path: path)
            guard result.success else {
                let text = result.error?.nilIfEmpty ?? String(localized: "This folder was not accepted.")
                refusal = text
                return .refused(text)
            }
            await refresh()
            return landed
        } catch {
            let text = error.localizedDescription
            refusal = text
            return .refused(text)
        }
    }
}
