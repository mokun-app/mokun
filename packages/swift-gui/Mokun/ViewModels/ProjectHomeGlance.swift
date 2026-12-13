import Foundation

/// What the Chats tab's overview column says about a project, from numbers the client already holds: the
/// instructions as edited, the documents and paths of the record, the memory and index counts of the runtime
/// that serves the project (nil while it serves another), and the files of the project's library.
struct ProjectHomeGlance {
    enum IndexState: Hashable {
        case off
        case files(Int)
        case failed
    }

    let project: ChatProject
    let instructions: String
    let memoryCount: Int?
    let indexStatus: MokunAPIService.ProjectKnowledgeStatus?
    let libraryEntries: [ProjectArtifactEntry]

    /// The instructions' text, nil while there are none.
    var instructionPreview: String? {
        let text = instructions.trimmingCharacters(in: .whitespacesAndNewlines)
        return text.isEmpty ? nil : text
    }

    /// The project's working folder by name; nil when it names none.
    var workingFolderName: String? { project.workingFolder?.name }
    /// Files every chat knows: the files list's own In-context entries once it is loaded, until then the record's rows
    /// (both are the runtime's manifest).
    var contextFileCount: Int {
        libraryEntries.isEmpty ? project.documentCount : libraryEntries.filter(\.isInContext).count
    }
    var readOnlyPathCount: Int { project.readOnlyPathCount }

    var indexState: IndexState? {
        guard let indexStatus else { return nil }
        // A file the index could not read is listed in the Index view; the index itself failed only when it holds nothing.
        if indexStatus.enabled, indexStatus.lastError != nil, indexStatus.fileCount == 0 { return .failed }
        return indexStatus.enabled ? .files(indexStatus.fileCount) : .off
    }

    // MARK: Context card

    /// One fact the Context card states.
    enum Fact: Hashable {
        case filesInContext(Int)
        case workingFolder(String)
        case readOnlyPaths(Int)
        case memories(Int)
        /// The index is worth knowing about only when it failed.
        case indexFailed
    }

    /// The most useful thing the card could still offer: files for the chats first, then a folder to read.
    enum Suggestion: Equatable {
        case addFiles
        case addReadOnlyFolder
    }

    /// Only what is set: a zero is not a fact. The index shows only when it failed.
    var facts: [Fact] {
        var facts: [Fact] = []
        if contextFileCount > 0 { facts.append(.filesInContext(contextFileCount)) }
        if let path = project.workingFolder?.path { facts.append(.workingFolder(path)) }
        if readOnlyPathCount > 0 { facts.append(.readOnlyPaths(readOnlyPathCount)) }
        if let memoryCount, memoryCount > 0 { facts.append(.memories(memoryCount)) }
        if indexState == .failed { facts.append(.indexFailed) }
        return facts
    }

    var suggestion: Suggestion? {
        if contextFileCount == 0 { return .addFiles }
        if readOnlyPathCount == 0 { return .addReadOnlyFolder }
        return nil
    }

    // MARK: Recent files

    /// How many recent files the overview names before "All".
    static let recentFilesShown = 3

    /// The project's latest files, whatever their saved state, newest change first.
    var recentFiles: [ProjectArtifactEntry] { Self.recentFiles(of: libraryEntries) }

    /// The newest `recentFilesShown` of `entries` (the project home's list and the empty chat's starters).
    static func recentFiles(of entries: [ProjectArtifactEntry]) -> [ProjectArtifactEntry] {
        Array(entries.sorted { $0.file.modifiedAt > $1.file.modifiedAt }.prefix(recentFilesShown))
    }

    var fileCount: Int { libraryEntries.count }
}
