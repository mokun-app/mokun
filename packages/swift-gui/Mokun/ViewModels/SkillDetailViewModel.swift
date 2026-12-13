import Foundation
import Observation

@MainActor
protocol SkillDetailAPI {
    func listSkillFiles(id: String) async throws -> [SkillFileNode]
    func readSkillFile(id: String, relativePath: String) async throws -> SkillFileContent?
}

extension MokunAPIService: SkillDetailAPI {}

/// Owns the asynchronous state for the skill detail screen.
///
/// File reads use a generation token in addition to task cancellation. Cancellation is
/// cooperative, so an older response must not be allowed to win if it completes late.
@MainActor
@Observable
final class SkillDetailViewModel {
    enum LoadError: LocalizedError {
        case fileUnavailable

        var errorDescription: String? {
            switch self {
            case .fileUnavailable: return String(localized: "The selected file is no longer available.")
            }
        }
    }

    var files: [SkillFileNode] = []
    var selectedPath: String?
    var fileContent: SkillFileContent?
    var isLoadingFiles = false
    var isLoadingFile = false
    var errorMessage: String?

    private var loadTask: Task<Void, Never>?
    private var fileTask: Task<Void, Never>?
    private var fileRequestGeneration = 0

    func cancelPendingWork() {
        loadTask?.cancel()
        fileTask?.cancel()
        loadTask = nil
        fileTask = nil
        fileRequestGeneration &+= 1
        isLoadingFiles = false
        isLoadingFile = false
    }

    func load(apiService: any SkillDetailAPI, skillID: String) {
        loadTask?.cancel()
        isLoadingFiles = true
        errorMessage = nil
        loadTask = Task { [weak self] in
            do {
                let loaded = try await apiService.listSkillFiles(id: skillID)
                guard !Task.isCancelled, let self else { return }
                files = loaded
                isLoadingFiles = false
                if let initial = defaultFile(in: loaded) {
                    select(initial, apiService: apiService, skillID: skillID)
                }
            } catch {
                guard !Task.isCancelled, let self else { return }
                isLoadingFiles = false
                errorMessage = error.localizedDescription
            }
        }
    }

    func select(_ node: SkillFileNode, apiService: any SkillDetailAPI, skillID: String) {
        guard !node.isDirectory else { return }
        fileTask?.cancel()
        fileRequestGeneration &+= 1
        let requestGeneration = fileRequestGeneration
        selectedPath = node.relativePath
        fileContent = nil
        isLoadingFile = true
        errorMessage = nil
        fileTask = Task { [weak self] in
            do {
                guard let content = try await apiService.readSkillFile(
                    id: skillID,
                    relativePath: node.relativePath
                ) else {
                    throw LoadError.fileUnavailable
                }
                guard !Task.isCancelled, let self, fileRequestGeneration == requestGeneration else { return }
                fileContent = content
            } catch {
                guard !Task.isCancelled, let self, fileRequestGeneration == requestGeneration else { return }
                fileContent = nil
                errorMessage = error.localizedDescription
            }
            if !Task.isCancelled, let self, fileRequestGeneration == requestGeneration {
                isLoadingFile = false
            }
        }
    }

    func defaultFile(in nodes: [SkillFileNode]) -> SkillFileNode? {
        if let skillMD = nodes.first(where: { !$0.isDirectory && $0.name.uppercased() == "SKILL.MD" }) {
            return skillMD
        }
        return firstFile(in: nodes)
    }

    private func firstFile(in nodes: [SkillFileNode]) -> SkillFileNode? {
        for node in nodes {
            if !node.isDirectory { return node }
            if let child = firstFile(in: node.children ?? []) { return child }
        }
        return nil
    }
}
