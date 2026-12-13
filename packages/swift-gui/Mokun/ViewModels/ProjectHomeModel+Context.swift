import Foundation

/// What the home changes on the project besides the three text fields: its context (documents, read-only
/// paths, memory links), its look, its design system and its pin. Every call is one runtime-owned mutation
/// through the store; a live chat runtime for the project then picks the change up.
extension ProjectHomeModel {
    func addDocuments(_ urls: [URL]) {
        mutate(String(localized: "Could not add project document")) { store, project in
            for url in urls { try await store.addDocument(to: project, sourceURL: url) }
        }
    }

    /// `confirm` asks before a folder joins the document index; a refused folder is skipped.
    func addReadOnlyPaths(_ urls: [URL], confirm: @escaping @MainActor (URL) async -> Bool) {
        mutate(String(localized: "Could not add read-only path")) { store, project in
            for url in urls {
                if FolderIndexConfirmationModel.isDirectory(url), !(await confirm(url)) { continue }
                try await store.addReadOnlyPath(to: project, url: url)
            }
        }
    }

    func removeDocument(_ document: ChatProjectDocument) {
        mutate(String(localized: "Could not remove document")) { store, project in
            try await store.removeDocument(document, from: project)
        }
    }

    func removeReadOnlyPath(_ entry: ChatProjectReadOnlyPath) {
        mutate(String(localized: "Could not remove path")) { store, project in
            try await store.removeReadOnlyPath(entry, from: project)
        }
    }

    func toggleMemoryLink(to other: ChatProject) {
        mutate(String(localized: "Could not update memory links")) { store, project in
            try await store.toggleMemoryLink(project, linkedProjectId: other.id)
        }
    }

    func selectIcon(_ iconId: String) {
        mutate(String(localized: "Could not change the icon")) { store, project in
            try await store.updateAppearance(project, icon: iconId)
        }
    }

    func selectColor(_ colorId: String) {
        mutate(String(localized: "Could not change the color")) { store, project in
            try await store.updateAppearance(project, color: colorId)
        }
    }

    func selectDesignSystem(_ systemId: String?) {
        mutate(String(localized: "Could not change the design system")) { store, project in
            try await store.updateDesignSystem(project, id: systemId)
        }
    }

    func togglePinned() {
        mutate(String(localized: "Could not pin the project")) { store, project in
            try await store.togglePinned(project)
        }
    }

    /// Runs one mutation on the project as the store holds it now.
    private func mutate(
        _ failure: String,
        _ operation: @escaping @MainActor (ChatProjectStore, ChatProject) async throws -> Void
    ) {
        guard let store, let project = store.project(with: projectId) else { return }
        Task {
            do {
                try await operation(store, project)
                refreshRuntime?()
            } catch {
                report?("\(failure): \(error.localizedDescription)")
            }
        }
    }
}
