import Foundation
import Observation

/// One `.mcpb` bundle on its way in: the runtime's preview, the user's answers
/// to its questions, and the install flight. `MCPViewModel` owns at most one.
@MainActor
@Observable
final class McpBundleInstallModel {
    let archiveURL: URL
    private(set) var preview: McpBundlePreview?
    var texts: [String: String] = [:]
    var flags: [String: Bool] = [:]
    var lists: [String: [String]] = [:]
    var error: String?
    private(set) var isLoading = true
    private(set) var isInstalling = false

    init(archiveURL: URL) {
        self.archiveURL = archiveURL
    }

    static func isBundleFile(_ url: URL) -> Bool {
        ["mcpb", "dxt"].contains(url.pathExtension.lowercased())
    }

    func load(apiService: MokunAPIService) async {
        isLoading = true
        defer { isLoading = false }
        do {
            let preview = try await apiService.previewMcpBundle(archivePath: archiveURL.path)
            self.preview = preview
            seedDefaults(preview.userConfig)
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func seedDefaults(_ fields: [McpBundleField]) {
        for field in fields {
            switch field.default {
            case .flag(let value): flags[field.key] = value
            case .number(let value): texts[field.key] = Self.numberText(value)
            case .text(let value): texts[field.key] = value
            case .list(let value): lists[field.key] = value
            case nil: break
            }
            if field.type == "boolean", flags[field.key] == nil { flags[field.key] = false }
        }
    }

    private static func numberText(_ value: Double) -> String {
        value.rounded() == value ? String(Int(value)) : String(value)
    }

    /// The first required question still unanswered, by its title.
    var missingRequiredTitle: String? {
        preview?.userConfig.first { field in
            guard field.required else { return false }
            if field.type == "boolean" { return false }
            if field.multiple { return (lists[field.key] ?? []).isEmpty }
            return (texts[field.key] ?? "").trimmingCharacters(in: .whitespaces).isEmpty
        }?.title
    }

    var canInstall: Bool {
        guard let preview, preview.incompatibility == nil else { return false }
        return !isInstalling && missingRequiredTitle == nil
    }

    func answers() -> [String: Any] {
        var values: [String: Any] = [:]
        for field in preview?.userConfig ?? [] {
            if field.type == "boolean" {
                values[field.key] = flags[field.key] ?? false
            } else if field.multiple {
                if let list = lists[field.key], !list.isEmpty { values[field.key] = list }
            } else if let text = texts[field.key], !text.isEmpty {
                values[field.key] = field.type == "number" ? (Double(text) ?? text) as Any : text
            }
        }
        return values
    }

    func addPath(_ url: URL, to field: McpBundleField) {
        if field.multiple {
            var list = lists[field.key] ?? []
            if !list.contains(url.path) { list.append(url.path) }
            lists[field.key] = list
        } else {
            texts[field.key] = url.path
        }
    }

    func removePath(_ path: String, from field: McpBundleField) {
        lists[field.key]?.removeAll { $0 == path }
    }

    /// True when the bundle is installed and its server added.
    func install(apiService: MokunAPIService, saveGlobal: Bool) async -> Bool {
        guard let preview, canInstall else { return false }
        isInstalling = true
        error = nil
        defer { isInstalling = false }
        do {
            try await apiService.installMcpBundle(
                archivePath: archiveURL.path,
                expectedDigest: preview.digest,
                userConfig: answers(),
                saveGlobal: saveGlobal
            )
            return true
        } catch {
            self.error = error.localizedDescription
            return false
        }
    }
}
