// DesignDraft.swift
// The start page's "new design" (Design tab overview): brief, files, output
// type, optional template and design system. Pure value logic; the store holds
// one draft and `DesignTabStore.create` sends it. Mirrors Tauri
// `domain/design-catalog.ts` draft helpers.

import Foundation

struct DesignDraft: Equatable {
    var brief = ""
    /// Files and screenshots sent with the brief (the project's runtime admits them).
    var files: [URL] = []
    /// Nil follows the catalog's default type; never silently the first.
    var outputType: String?
    /// A pack template of the chosen type; nil starts from the type alone.
    var template: String?
    /// A pack or imported design system; nil uses the template's own look.
    var designSystem: String?
    /// The design folder the next design is created in ("+" on a folder row); nil is loose.
    var folderId: String?

    /// The chosen type while the catalog still offers it, else the catalog's
    /// default. An older runtime names no default: then nothing is chosen
    /// until the user picks a type.
    func selectedType(in pack: DesignPack) -> String? {
        if let outputType, pack.outputType(outputType) != nil { return outputType }
        return pack.defaultOutputType
    }

    /// The chosen template while it belongs to the selected type.
    func selectedTemplate(in pack: DesignPack) -> String? {
        guard let template, pack.templates(for: selectedType(in: pack)).contains(where: { $0.id == template }) else { return nil }
        return template
    }

    /// The chosen design system while the catalog still lists it. A removed
    /// one is neither shown as chosen nor sent with the brief.
    func selectedDesignSystem(in pack: DesignPack) -> String? {
        guard let designSystem, pack.designSystems.contains(where: { $0.id == designSystem }) else { return nil }
        return designSystem
    }

    func canCreate(in pack: DesignPack, isCreating: Bool) -> Bool {
        !brief.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && selectedType(in: pack) != nil && !isCreating
    }

    /// A type tile: a template of another type no longer applies.
    mutating func selectType(_ id: String, in pack: DesignPack) {
        outputType = id
        template = selectedTemplate(in: pack)
    }

    /// A template chip selects its type too; picking the chosen one again clears it.
    mutating func toggleTemplate(_ entry: DesignTemplateEntry) {
        outputType = entry.outputType
        template = template == entry.id ? nil : entry.id
    }

    mutating func addFiles(_ urls: [URL]) {
        for url in urls where url.isFileURL && !files.contains(url) {
            files.append(url)
        }
    }

    /// Dropped items split by what the brief takes: files only. A folder is
    /// refused with the reason, anything that is not a file URL is ignored.
    static func attachable(
        _ urls: [URL], isDirectory: (URL) -> Bool
    ) -> (files: [URL], refusal: String?) {
        var files: [URL] = []
        var folders: [String] = []
        for url in urls where url.isFileURL {
            if isDirectory(url) { folders.append(url.lastPathComponent) } else { files.append(url) }
        }
        let refusal = folders.isEmpty
            ? nil
            : String(localized: "Folders cannot be attached to a brief: \(folders.joined(separator: ", ")). Attach files.")
        return (files, refusal)
    }

    mutating func removeFile(_ url: URL) {
        files.removeAll { $0 == url }
    }

    /// A removed library system no longer applies.
    mutating func systemRemoved(_ id: String) {
        if designSystem == id { designSystem = nil }
    }

    /// After a create: the brief and its files are sent. The next design starts
    /// from the catalog's default type again; only the design system stays.
    mutating func didCreate() {
        outputType = nil
        template = nil
        brief = ""
        files = []
        folderId = nil
    }
}

/// The tabs under the start page's composer.
enum DesignLibraryTab: String, CaseIterable, Identifiable {
    case projects, systems, templates

    var id: String { rawValue }

    var title: String {
        switch self {
        case .projects: return String(localized: "Designs")
        case .systems: return String(localized: "Design systems")
        case .templates: return String(localized: "Templates")
        }
    }

    var help: String {
        switch self {
        case .projects: return String(localized: "Your designs")
        case .systems: return String(localized: "Colors, type and components every new design can start from")
        case .templates: return String(localized: "Starting points for each kind of design, with a preview")
        }
    }
}

extension DesignTabText {
    /// "name (reason)" per file the project would not take with the brief.
    static func refusedFiles(_ files: [(name: String, reason: String)]) -> String {
        files.map { "\($0.name) (\($0.reason))" }.joined(separator: "; ")
    }

    /// Example briefs for the empty composer (one per visit, not per keystroke).
    static let briefExamples = [
        String(localized: "Make a pitch deck for a new product"),
        String(localized: "Design onboarding for a fitness app, calm and spacious"),
        String(localized: "A landing page for a neighborhood bakery"),
        String(localized: "A dashboard for a small online shop's weekly sales"),
        String(localized: "Wireframe the checkout flow of a ticket app"),
        String(localized: "A one-page résumé for a product designer")
    ]

    /// The example for `seed` (stable for a visit, any integer).
    static func briefExample(seed: Int) -> String {
        briefExamples[((seed % briefExamples.count) + briefExamples.count) % briefExamples.count]
    }
}
