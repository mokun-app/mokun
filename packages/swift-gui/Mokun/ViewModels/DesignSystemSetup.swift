// DesignSystemSetup.swift
// "Set up your design system",
// modeled on Claude Design: a name and blurb, GitHub links, local code
// folders, `.fig` files, fonts / logos / assets and notes. "Continue to
// generation" hands everything to the runtime (`prepareDesignSystemSetup`:
// shallow clones, `.fig` parsing, the brief's wording), then creates a
// `design_system` project with the existing project APIs — the brief, the
// prepared files, and every folder / clone as a read-only path. The client
// only collects and forwards. Mirrors Tauri `app/use-design-setup.ts`.

import Foundation
import Observation

/// What `prepareDesignSystemSetup` answers: the brief the runtime worded, the
/// folders the new project may read, files for its brief, and what it skipped.
struct DesignSystemSetupPrepared: Equatable {
    let brief: String
    let readOnlyPaths: [String]
    let files: [String]
    let warnings: [String]

    /// Nil unless `success` and a brief came back.
    static func decode(_ value: Any?) -> DesignSystemSetupPrepared? {
        guard let record = value as? [String: Any], record["success"] as? Bool == true,
              let brief = record["brief"] as? String,
              !brief.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
        func strings(_ key: String) -> [String] {
            (record[key] as? [Any] ?? []).compactMap { $0 as? String }.filter { !$0.isEmpty }
        }
        return DesignSystemSetupPrepared(
            brief: brief,
            readOnlyPaths: strings("readOnlyPaths"),
            files: strings("files"),
            warnings: strings("warnings")
        )
    }
}

/// What `createDesignSystemSetupProject` answers: the new project (a
/// `listProjects` row) and what the host could not attach.
struct DesignSystemSetupCreated: Equatable {
    let projectId: String
    /// The brief the project's runtime will send, when the row carries it (for the echo).
    let brief: String?
    let warnings: [String]

    static func decode(_ value: Any?) -> DesignSystemSetupCreated? {
        guard let record = value as? [String: Any], record["success"] as? Bool == true,
              let project = record["project"] as? [String: Any],
              let id = project["id"] as? String, !id.isEmpty else { return nil }
        let brief = (project["pendingBrief"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
        return DesignSystemSetupCreated(
            projectId: id,
            brief: brief?.isEmpty == false ? brief : nil,
            warnings: (record["warnings"] as? [Any] ?? []).compactMap { $0 as? String }.filter { !$0.isEmpty }
        )
    }
}

/// The form's values; pure, so the rules are testable.
struct DesignSystemSetupForm: Equatable {
    var name = ""
    var blurb = ""
    var notes = ""
    var githubUrls: [String] = []
    /// Website addresses (https); the runtime captures each once as a source.
    var websiteUrls: [String] = []
    var folders: [URL] = []
    var figFiles: [URL] = []
    /// PowerPoint templates (`.pptx` / `.potx`); the runtime reads each into a draft design system.
    var officeFiles: [URL] = []
    var assetFiles: [URL] = []

    var trimmedName: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }
    var canContinue: Bool { !trimmedName.isEmpty }

    /// A repository link as typed: a full URL with a host and a path, an
    /// `scp`-style `git@host:owner/repo`, or the `owner/repo` shorthand (read
    /// as GitHub). Nil for anything else — the runtime's URL guard decides the rest.
    static func normalizedRepositoryURL(_ text: String) -> String? {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !trimmed.contains(where: \.isWhitespace) else { return nil }
        if let url = URL(string: trimmed), let scheme = url.scheme?.lowercased() {
            guard ["https", "http", "ssh", "git"].contains(scheme), url.host?.isEmpty == false,
                  url.path.split(separator: "/").count >= 2 else { return nil }
            return trimmed
        }
        if trimmed.hasPrefix("git@"), trimmed.contains(":") { return trimmed }
        let parts = trimmed.split(separator: "/", omittingEmptySubsequences: false)
        if parts.count == 2, parts.allSatisfy({ !$0.isEmpty && !$0.hasPrefix(".") }) {
            return "https://github.com/\(trimmed)"
        }
        return nil
    }

    /// A website address as typed: `https` with a host, and not a GitHub one
    /// (that is a repository). Nil for anything else — the runtime's URL guard
    /// decides the rest (`url_refused` for an address on a private network).
    static func normalizedWebsiteURL(_ text: String) -> String? {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !trimmed.contains(where: \.isWhitespace),
              let url = URL(string: trimmed), url.scheme?.lowercased() == "https",
              let host = url.host?.lowercased(), !host.isEmpty, !isGitHubHost(host) else { return nil }
        return trimmed
    }

    static func isGitHubHost(_ host: String) -> Bool {
        host == "github.com" || host.hasSuffix(".github.com")
    }

    /// Adds a website address once; false when it is not one.
    mutating func addWebsite(_ text: String) -> Bool {
        guard let url = Self.normalizedWebsiteURL(text) else { return false }
        if !websiteUrls.contains(url) { websiteUrls.append(url) }
        return true
    }

    /// What to say about text that is not a website address.
    static func notAWebsiteLink(_ text: String) -> String {
        String(localized: "“\(text)” is not a website address. Paste an https address, like https://example.com.")
    }

    /// Adds a repository link once; false when it is not one.
    mutating func addRepository(_ text: String) -> Bool {
        guard let url = Self.normalizedRepositoryURL(text) else { return false }
        if !githubUrls.contains(url) { githubUrls.append(url) }
        return true
    }

    /// What to say about text that is not a repository link.
    static func notARepositoryLink(_ text: String) -> String {
        String(localized: "“\(text)” is not a repository link. Paste its address, like https://github.com/owner/repo.")
    }

    enum Slot {
        case folders, fig, office, assets

        /// The row's own title, so a refusal names where the drop landed.
        var title: String {
            switch self {
            case .folders: return String(localized: "Code on this Mac")
            case .fig: return String(localized: "Figma file")
            case .office: return String(localized: "PowerPoint template")
            case .assets: return String(localized: "Fonts, logos and assets")
            }
        }
    }

    /// Dropped or browsed items, each into the slot it fits: folders only as
    /// code folders, `.fig` files as Figma files, `.pptx` / `.potx` files as
    /// PowerPoint templates, other files as assets. A
    /// drop on a slot keeps only what fits that slot. Returns how many items
    /// were taken (already-present ones count).
    @discardableResult
    mutating func add(_ urls: [URL], to slot: Slot, isDirectory: (URL) -> Bool) -> Int {
        var taken = 0
        for url in urls where url.isFileURL {
            let directory = isDirectory(url)
            let isFig = !directory && url.pathExtension.lowercased() == "fig"
            let isOffice = !directory && Self.officeExtensions.contains(url.pathExtension.lowercased())
            switch slot {
            case .folders where directory: append(url, to: &folders)
            case .fig where isFig: append(url, to: &figFiles)
            case .office where isOffice: append(url, to: &officeFiles)
            case .assets where !directory && !isFig && !isOffice: append(url, to: &assetFiles)
            case .assets where isFig: append(url, to: &figFiles)
            case .assets where isOffice: append(url, to: &officeFiles)
            default: continue
            }
            taken += 1
        }
        return taken
    }

    /// The extensions of a PowerPoint template or deck the runtime reads.
    static let officeExtensions: Set<String> = ["pptx", "potx"]

    mutating func remove(_ url: URL) {
        folders.removeAll { $0 == url }
        figFiles.removeAll { $0 == url }
        officeFiles.removeAll { $0 == url }
        assetFiles.removeAll { $0 == url }
    }

    private func append(_ url: URL, to list: inout [URL]) {
        if !list.contains(url) { list.append(url) }
    }

    /// The `prepareDesignSystemSetup` params; empty parts are left out.
    var wireValue: [String: Any] {
        var params: [String: Any] = ["name": trimmedName]
        let blurb = blurb.trimmingCharacters(in: .whitespacesAndNewlines)
        let notes = notes.trimmingCharacters(in: .whitespacesAndNewlines)
        if !blurb.isEmpty { params["blurb"] = blurb }
        if !notes.isEmpty { params["notes"] = notes }
        if !githubUrls.isEmpty { params["githubUrls"] = githubUrls }
        if !websiteUrls.isEmpty { params["urls"] = websiteUrls }
        if !folders.isEmpty { params["folders"] = folders.map(\.path) }
        if !figFiles.isEmpty { params["figFiles"] = figFiles.map(\.path) }
        if !officeFiles.isEmpty { params["officeFiles"] = officeFiles.map(\.path) }
        if !assetFiles.isEmpty { params["assetFiles"] = assetFiles.map(\.path) }
        return params
    }

    /// A runtime without the setup step: the user's own words become the
    /// draft's brief (nothing is added or translated), the files go with it.
    var fallbackBrief: String {
        [trimmedName, blurb, notes, (githubUrls + websiteUrls).joined(separator: "\n")]
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
            .joined(separator: "\n\n")
    }
}

/// An address a design may read from: a GitHub repository (fetched with the
/// user's git) or any other https website (captured once) — the runtime's own split.
enum DesignSourceLink: Equatable {
    case repository(String)
    case website(String)

    var url: String {
        switch self {
        case .repository(let url), .website(let url): return url
        }
    }

    static func classify(_ text: String) -> DesignSourceLink? {
        if let site = DesignSystemSetupForm.normalizedWebsiteURL(text) { return .website(site) }
        return DesignSystemSetupForm.normalizedRepositoryURL(text).map(DesignSourceLink.repository)
    }

    static func notALink(_ text: String) -> String {
        String(localized: "“\(text)” is not a repository or website link. Paste its address, like https://github.com/owner/repo or https://example.com.")
    }
}

@MainActor
@Observable
final class DesignSystemSetupStore {
    var form = DesignSystemSetupForm()
    /// The GitHub field's text before Add.
    var repositoryDraft = ""
    /// The website field's text before Add.
    var websiteDraft = ""
    /// A setup run is in flight, from the runtime's preparation to the project listed (`running`).
    private(set) var isPreparing = false
    var error: String?
    /// What the runtime skipped (a repository too large, an unreadable `.fig`).
    private(set) var warnings: [String] = []

    var canContinue: Bool { form.canContinue && !isPreparing }

    func addWebsiteDraft() {
        guard !websiteDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        if form.addWebsite(websiteDraft) {
            websiteDraft = ""
            error = nil
        } else {
            error = DesignSystemSetupForm.notAWebsiteLink(websiteDraft)
        }
    }

    /// Links typed but not added yet still count.
    private func addPendingDrafts() {
        if !repositoryDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { addRepositoryDraft() }
        if error == nil, !websiteDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { addWebsiteDraft() }
    }

    func addRepositoryDraft() {
        guard !repositoryDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        if form.addRepository(repositoryDraft) {
            repositoryDraft = ""
            error = nil
        } else {
            error = DesignSystemSetupForm.notARepositoryLink(repositoryDraft)
        }
    }

    /// True when something was taken; a drop that fits nothing says where it did not belong.
    @discardableResult
    func add(_ urls: [URL], to slot: DesignSystemSetupForm.Slot) -> Bool {
        let taken = form.add(urls, to: slot) { url in
            (try? url.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true
        }
        if taken == 0, urls.contains(where: \.isFileURL) {
            error = String(localized: "Nothing was added: “\(slot.title)” does not take that.")
        }
        return taken > 0
    }

    /// Holds `isPreparing` for the whole of `work`, so Continue stays off until the project is listed.
    func running<T>(_ work: () async -> T) async -> T {
        isPreparing = true
        defer { isPreparing = false }
        return await work()
    }

    /// A fresh form. A preparation in flight keeps `isPreparing` until it
    /// returns, so a reopened page cannot start a second project.
    func reset() {
        form = DesignSystemSetupForm()
        repositoryDraft = ""
        websiteDraft = ""
        error = nil
        warnings = []
    }

    /// One step: the host prepares and creates the project. `unsupported`
    /// when the host predates it (the caller takes the two-step path).
    func createProject(client: any DesignTabClient) async -> (created: DesignSystemSetupCreated?, unsupported: Bool) {
        guard form.canContinue else { return (nil, false) }
        error = nil
        addPendingDrafts()
        guard error == nil else { return (nil, false) }
        do {
            let created = try await client.createDesignSystemSetupProject(form)
            warnings = created.warnings
            return (created, false)
        } catch {
            if APIError.isUnknownAction(error) { return (nil, true) }
            self.error = DesignFailure.text(error)
            return (nil, false)
        }
    }

    /// Runs the runtime's preparation; nil (with `error`) when it failed.
    /// `unsupported` is true when the runtime predates the setup step.
    func prepare(client: any DesignTabClient) async -> (prepared: DesignSystemSetupPrepared?, unsupported: Bool) {
        guard form.canContinue else { return (nil, false) }
        error = nil
        addPendingDrafts()
        guard error == nil else { return (nil, false) }
        do {
            let prepared = try await client.prepareDesignSystemSetup(form)
            warnings = prepared.warnings
            return (prepared, false)
        } catch {
            if APIError.isUnknownAction(error) { return (nil, true) }
            self.error = DesignFailure.text(error)
            return (nil, false)
        }
    }
}

extension DesignTabStore {
    /// Opens the setup page in place of the start page (Back returns).
    func openDesignSystemSetup() {
        guard pack.outputType(Self.designSystemOutputType) != nil else { return }
        if !setup.isPreparing { setup.reset() }
        isSetupOpen = true
    }

    /// Back / Esc. Not while the sources are being prepared or the project is
    /// created: that work ends in a project, and leaving would let a second
    /// "Continue" create it again.
    func closeDesignSystemSetup() {
        guard !setup.isPreparing, !isCreating else { return }
        isSetupOpen = false
    }

    /// Back and Esc are unavailable while the setup is working.
    var canLeaveDesignSystemSetup: Bool { !setup.isPreparing && !isCreating }

    /// "Continue to generation": the host prepares the sources and creates the
    /// `design_system` project with its brief, files and read-only folders
    /// (`createDesignSystemSetupProject`). An older host takes two steps here
    /// (prepare, then create + attach); one without the setup step gets a
    /// draft of the design-system type with the user's words and files.
    func continueDesignSystemSetup(projects: ChatProjectStore) async -> ChatProject? {
        guard let client, !setup.isPreparing else { return nil }
        let origin = openProjectId
        return await setup.running { await runDesignSystemSetup(projects: projects, client: client, origin: origin) }
    }

    private func runDesignSystemSetup(projects: ChatProjectStore, client: any DesignTabClient, origin: String?) async -> ChatProject? {
        let (created, oneStepMissing) = await setup.createProject(client: client)
        if let created {
            await projects.refresh()
            guard isSetupOpen, openProjectId == origin else {
                // The user went elsewhere meanwhile: the design exists, but the window stays where they are.
                notice = DesignNotice(text: String(localized: "The design system “\(setup.form.trimmedName)” was created. Find it under Designs."))
                setup.reset()
                return nil
            }
            guard let project = projects.project(with: created.projectId) else {
                setup.error = String(localized: "The design system was created but is not listed yet. Find it under Projects.")
                return nil
            }
            didCreate(project, brief: created.brief)
            if !created.warnings.isEmpty { notice = DesignNotice(text: created.warnings.joined(separator: " · ")) }
            isSetupOpen = false
            setup.reset()
            return project
        }
        guard oneStepMissing else { return nil }
        return await continueInTwoSteps(projects: projects, client: client)
    }

    private func continueInTwoSteps(projects: ChatProjectStore, client: any DesignTabClient) async -> ChatProject? {
        let form = setup.form
        let (prepared, unsupported) = await setup.prepare(client: client)
        if unsupported {
            draft.brief = form.fallbackBrief
            draft.addFiles(form.figFiles + form.officeFiles + form.assetFiles)
            startDesignSystemDraft()
            isSetupOpen = false
            return nil
        }
        guard let prepared else { return nil }
        guard let project = await create(
            brief: prepared.brief,
            name: form.trimmedName,
            outputType: Self.designSystemOutputType,
            template: nil,
            designSystem: nil,
            files: prepared.files.map { URL(fileURLWithPath: $0) },
            projects: projects
        ) else {
            setup.error = createError
            return nil
        }
        var unread: [String] = []
        for path in prepared.readOnlyPaths {
            do {
                try await projects.addReadOnlyPath(to: project, url: URL(fileURLWithPath: path))
            } catch {
                unread.append(URL(fileURLWithPath: path).lastPathComponent)
            }
        }
        if !unread.isEmpty { previewError = String(localized: "Not added as a source: \(unread.joined(separator: ", "))") }
        // What the runtime skipped stays readable under the preview bar.
        if !prepared.warnings.isEmpty { notice = DesignNotice(text: prepared.warnings.joined(separator: " · ")) }
        isSetupOpen = false
        setup.reset()
        return project
    }
}

extension APIError {
    /// The runtime does not know the method (an older runtime): callers fall
    /// back or hide the feature. The router's own protocol text, not prose.
    static func isUnknownAction(_ error: Error) -> Bool {
        guard case APIError.serverError(let message) = error else { return false }
        return message.hasPrefix("Unknown action")
    }
}
