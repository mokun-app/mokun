// ChatProjectStore+DesignFolders.swift
// Design folder mutations (UI: "Projects"): the runtime owns every change; the
// store asks, then reloads the one index so folders and designs stay in step.

import Foundation

extension ChatProjectStore {
    func designFolder(with id: String?) -> DesignFolder? {
        guard let id else { return nil }
        return designFolders.first { $0.id == id }
    }

    /// The folder `design` sits in; nil for a loose design or one whose folder is gone.
    func folder(of design: ChatProject) -> DesignFolder? {
        designFolder(with: design.design?.folderId)
    }

    @discardableResult
    func createDesignFolder(name: String) async throws -> DesignFolder {
        let api = try requireAPI()
        let id = try await api.createDesignFolder(
            name: name.trimmingCharacters(in: .whitespacesAndNewlines), icon: nil, color: nil
        )
        try await reload(from: api)
        guard let folder = designFolder(with: id) else { throw StoreError.projectMissing }
        return folder
    }

    func renameDesignFolder(_ folder: DesignFolder, to name: String) async throws {
        try await updateDesignFolder(folder, ["name": name.trimmingCharacters(in: .whitespacesAndNewlines)])
    }

    func toggleDesignFolderPinned(_ folder: DesignFolder) async throws {
        try await updateDesignFolder(folder, ["pinned": !folder.isPinned])
    }

    /// The folder's design system; nil clears it (members keep their copies).
    func setDesignFolderSystem(_ folder: DesignFolder, _ designSystem: String?) async throws {
        try await updateDesignFolder(folder, ["designSystem": designSystem as Any? ?? NSNull()])
    }

    /// Its designs become loose; nothing is deleted with the folder.
    func deleteDesignFolder(_ folder: DesignFolder) async throws {
        let api = try requireAPI()
        try await api.deleteDesignFolder(id: folder.id)
        try await reload(from: api)
    }

    /// `folderId` nil takes the design out of its folder.
    func moveDesign(_ design: ChatProject, toFolder folderId: String?) async throws {
        guard design.design?.folderId != folderId else { return }
        let api = try requireAPI()
        try await api.moveDesignToFolder(id: design.id, folderId: folderId)
        try await reload(from: api)
    }

    /// A design that picked its own system follows its folder's again.
    func useFolderDesignSystem(_ design: ChatProject) async throws {
        guard var fact = design.design else { return }
        fact.designSystem = nil
        fact.ownDesignSystem = false
        try await updateDesign(design, fact)
    }

    private func updateDesignFolder(_ folder: DesignFolder, _ fields: [String: Any]) async throws {
        let api = try requireAPI()
        try await api.updateDesignFolder(id: folder.id, fields: fields)
        try await reload(from: api)
    }
}
