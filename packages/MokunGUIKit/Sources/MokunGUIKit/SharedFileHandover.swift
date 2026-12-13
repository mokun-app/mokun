import Foundation
import UniformTypeIdentifiers

/// How files reach the Companion's composer from outside the chat: the Share Extension of another app's
/// share sheet, and the clipboard. Both arrive as `NSItemProvider`s and leave as files on disk, which the
/// composer attaches like files picked by hand.
///
/// The Share Extension copies a share into a batch folder of the app group's container and opens
/// `mokun-companion://share?batch=<id>`; the app attaches that batch and deletes it. Any app can open
/// such a link, so the app only reads a batch whose id is a UUID inside its own container.
public enum SharedFileHandover {
    /// The app group the Companion and its Share Extension both carry (their entitlements name it).
    public static let appGroup = "group.app.mokun.companion"
    /// The deep link's query item naming a batch.
    public static let batchQueryItem = "batch"

    /// The folder all batches live in; nil when the app group is not provisioned.
    public static func inbox(fileManager: FileManager = .default) -> URL? {
        fileManager.containerURL(forSecurityApplicationGroupIdentifier: appGroup)?
            .appendingPathComponent("share-inbox", isDirectory: true)
    }

    /// A fresh, empty batch folder under `inbox`.
    public static func newBatch(in inbox: URL, fileManager: FileManager = .default) throws -> (id: String, folder: URL) {
        let id = UUID().uuidString
        let folder = inbox.appendingPathComponent(id, isDirectory: true)
        try fileManager.createDirectory(at: folder, withIntermediateDirectories: true)
        return (id, folder)
    }

    /// The folder of batch `id` under `inbox`; nil for an id that is no UUID (a crafted link cannot climb out).
    public static func batchFolder(id: String, in inbox: URL) -> URL? {
        guard let uuid = UUID(uuidString: id) else { return nil }
        return inbox.appendingPathComponent(uuid.uuidString, isDirectory: true)
    }

    /// The regular files of a batch folder, by name.
    public static func files(in folder: URL, fileManager: FileManager = .default) -> [URL] {
        let names = (try? fileManager.contentsOfDirectory(atPath: folder.path)) ?? []
        return names.sorted().map { folder.appendingPathComponent($0) }.filter { url in
            (try? url.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile) == true
        }
    }

    /// Removes batches older than `age`: a share whose app never opened must not stay in the container.
    public static func sweep(inbox: URL, olderThan age: TimeInterval, now: Date = Date(), fileManager: FileManager = .default) {
        let folders = (try? fileManager.contentsOfDirectory(
            at: inbox, includingPropertiesForKeys: [.creationDateKey], options: [.skipsHiddenFiles])) ?? []
        for folder in folders {
            let created = (try? folder.resourceValues(forKeys: [.creationDateKey]).creationDate) ?? .distantPast
            if now.timeIntervalSince(created) > age { try? fileManager.removeItem(at: folder) }
        }
    }

    // MARK: - Item providers

    /// What a provider carries for the composer: a file to attach, a web link, or plain text.
    public enum Payload: Equatable {
        case file(UTType)
        case webLink
        case text
    }

    /// Pictures, movies and files are attachments; a web link and a text snippet go into the message.
    public static func payload(of provider: NSItemProvider) -> Payload? {
        let types = provider.registeredContentTypes
        if let media = types.first(where: { $0.conforms(to: .image) || $0.conforms(to: .audiovisualContent) }) {
            return .file(media)
        }
        if types.contains(where: { $0.conforms(to: .fileURL) }) || provider.suggestedName != nil,
           let data = types.first(where: { $0.conforms(to: .data) && !$0.conforms(to: .url) }) {
            return .file(data)
        }
        if types.contains(where: { $0.conforms(to: .url) }) { return .webLink }
        if types.contains(where: { $0.conforms(to: .plainText) }) { return .text }
        if let data = types.first(where: { $0.conforms(to: .data) }) { return .file(data) }
        return nil
    }

    /// Copies the provider's `type` representation into `folder` under its own name; nil when it cannot be read.
    /// On the main actor, where share and paste hand their providers over (an item provider is not sendable).
    @MainActor
    public static func copyFile(from provider: NSItemProvider, type: UTType, into folder: URL) async -> URL? {
        let name = fileName(suggested: provider.suggestedName, type: type)
        return await withCheckedContinuation { continuation in
            _ = provider.loadFileRepresentation(for: type, openInPlace: false) { source, _, _ in
                // The source exists only inside this callback: copy before returning.
                guard let source else { return continuation.resume(returning: nil) }
                let target = uniqueURL(for: name.isEmpty ? source.lastPathComponent : name, in: folder)
                do {
                    try FileManager.default.copyItem(at: source, to: target)
                    continuation.resume(returning: target)
                } catch {
                    continuation.resume(returning: nil)
                }
            }
        }
    }

    /// The provider's name with the extension of its type when it carries none.
    static func fileName(suggested: String?, type: UTType) -> String {
        let base = (suggested ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "/", with: "_")
        guard !base.isEmpty else { return "" }
        guard (base as NSString).pathExtension.isEmpty, let ext = type.preferredFilenameExtension else { return base }
        return "\(base).\(ext)"
    }

    /// `name` in `folder`, numbered when a file of that name is there already.
    static func uniqueURL(for name: String, in folder: URL, fileManager: FileManager = .default) -> URL {
        var candidate = folder.appendingPathComponent(name)
        let stem = (name as NSString).deletingPathExtension
        let ext = (name as NSString).pathExtension
        var index = 2
        while fileManager.fileExists(atPath: candidate.path) {
            let numbered = ext.isEmpty ? "\(stem) \(index)" : "\(stem) \(index).\(ext)"
            candidate = folder.appendingPathComponent(numbered)
            index += 1
        }
        return candidate
    }
}
