import AppKit
import Foundation
import UniformTypeIdentifiers

/// One thing the user asked to attach, before the runtime admits it.
///
/// The client never decides image-vs-document: the runtime classifies by file
/// CONTENT and returns `kind`. Extension/UTType checks here only choose a
/// thumbnail vs an icon while the attach call is in flight.
enum AttachmentCandidate {
    /// A real file. Its ORIGINAL path goes to `attach` — the runtime makes the
    /// durable copy, so nothing is staged in `$TMPDIR`. `ownedTemporaryFile`
    /// is set only when the app itself created the file (received file
    /// promise); it is deleted once `attach` returns.
    case file(URL, label: String, ownedTemporaryFile: URL?)
    /// Raw clipboard bytes with no file behind them (pasted screenshot, PDF
    /// data). `preview` is non-nil for images.
    case pastedData(Data, fileExtension: String, preview: NSImage?)
}

/// Everything one paste / drop produced. Rejections are messages, never
/// silent drops; file promises are received asynchronously by the caller.
struct AttachmentImport {
    var candidates: [AttachmentCandidate] = []
    var errors: [String] = []
    var filePromises: [NSFilePromiseReceiver] = []

    var isEmpty: Bool { candidates.isEmpty && errors.isEmpty && filePromises.isEmpty }
}

enum ChatAttachmentSupport {
    /// Any regular file. Type trust (size, signature, decode) is runtime-owned.
    static let allowedContentTypes: [UTType] = [.data]

    // MARK: - Cheap validation (no file IO, no copies)

    /// Drag validation — runs on every `draggingUpdated`, so it only inspects
    /// pasteboard *types*; reading and staging happen in the drop itself.
    static func pasteboardHasAttachableContent(_ pasteboard: NSPasteboard = .general) -> Bool {
        hasFileURLs(pasteboard)
            || hasImageData(pasteboard)
            || hasDocumentData(pasteboard)
            || pasteboard.canReadObject(forClasses: [NSFilePromiseReceiver.self], options: nil)
    }

    /// Paste routing: files and images attach; plain text of any length wins
    /// over rich text/document representations of that same text and stays
    /// inline in the composer.
    static func shouldHandlePasteAsAttachment(_ pasteboard: NSPasteboard = .general) -> Bool {
        if hasFileURLs(pasteboard) || hasImageData(pasteboard) { return true }
        if pasteboardPlainText(pasteboard) != nil { return false }
        return hasDocumentData(pasteboard)
    }

    // MARK: - Import (the one reader for paste, text-view drop and chat-area drop)

    static func collectImports(from pasteboard: NSPasteboard) -> AttachmentImport {
        var result = AttachmentImport()

        // Real files FIRST. A copied/dragged Finder file also puts its *icon*
        // on the pasteboard as an image — the original file is authoritative.
        let urls = fileURLs(from: pasteboard)
        if !urls.isEmpty { return importFileURLs(urls) }

        var sawImage = false
        for item in pasteboard.pasteboardItems ?? [] {
            guard let type = preferredImageType(in: item.types) else { continue }
            sawImage = true
            if let data = item.data(forType: type), let encoded = encodePastedImage(data, type: type) {
                result.candidates.append(.pastedData(encoded.data, fileExtension: encoded.ext, preview: encoded.preview))
            } else {
                result.errors.append(String(localized: "A pasted image could not be read — save it to a file and attach that instead."))
            }
        }
        if sawImage { return result }

        if pasteboardPlainText(pasteboard) == nil {
            for item in pasteboard.pasteboardItems ?? [] {
                guard let type = documentPasteboardTypes.first(where: { item.types.contains($0) }) else { continue }
                if let data = item.data(forType: type), !data.isEmpty {
                    result.candidates.append(.pastedData(data, fileExtension: documentExtension(for: type), preview: nil))
                } else {
                    result.errors.append(String(localized: "Pasted content could not be read."))
                }
            }
            if !result.isEmpty { return result }
        }

        // Browser/Mail drags deliver file *promises*: the file only exists
        // once received into a destination directory.
        if let receivers = pasteboard.readObjects(forClasses: [NSFilePromiseReceiver.self]) as? [NSFilePromiseReceiver] {
            result.filePromises = receivers
        }
        return result
    }

    /// File URLs from the picker, Finder drop or paste — sent as-is (original
    /// path); folders and unreadable items become messages.
    static func importFileURLs(_ urls: [URL]) -> AttachmentImport {
        var result = AttachmentImport()
        for url in urls {
            if let message = rejectionMessage(for: url) {
                result.errors.append(message)
            } else {
                result.candidates.append(.file(url, label: url.lastPathComponent, ownedTemporaryFile: nil))
            }
        }
        return result
    }

    /// One banner line for several rejections.
    static func errorSummary(_ errors: [String]) -> String? {
        guard let first = errors.first else { return nil }
        return errors.count == 1 ? first : String(localized: "\(first) (+\(errors.count - 1) more)")
    }

    /// Drag types the composer text view must accept on top of NSTextView's own.
    static var dragTypes: [NSPasteboard.PasteboardType] {
        [.fileURL, legacyFilenamesType] + preferredImageTypes + documentPasteboardTypes
            + NSFilePromiseReceiver.readableDraggedTypes.map { NSPasteboard.PasteboardType($0) }
    }

    /// Receives promised files into app-owned temp directories and delivers
    /// each one (or its failure) on the main actor.
    static func receiveFilePromises(
        _ receivers: [NSFilePromiseReceiver],
        deliver: @escaping @MainActor @Sendable (_ file: URL?, _ error: String?) -> Void
    ) {
        for receiver in receivers {
            let dropDir = FileManager.default.temporaryDirectory
                .appendingPathComponent("mokun-drop-\(UUID().uuidString)", isDirectory: true)
            do {
                try FileManager.default.createDirectory(at: dropDir, withIntermediateDirectories: true)
            } catch {
                let message = String(localized: "Could not receive the dropped file: \(error.localizedDescription)")
                Task { @MainActor in deliver(nil, message) }
                continue
            }
            receiver.receivePromisedFiles(
                atDestination: dropDir,
                options: [:],
                operationQueue: filePromiseQueue
            ) { url, error in
                let message: String? = error.map {
                    String(localized: "Could not receive “\(url.lastPathComponent)”: \($0.localizedDescription)")
                }
                Task { @MainActor in deliver(message == nil ? url : nil, message) }
            }
        }
    }

    /// Why a file URL cannot be attached, or nil when it is a non-empty
    /// regular file. Type admission itself stays runtime-owned.
    static func rejectionMessage(for url: URL) -> String? {
        let name = url.lastPathComponent
        guard url.isFileURL else { return String(localized: "“\(name)” is not a local file.") }
        let keys: Set<URLResourceKey> = [.isDirectoryKey, .isPackageKey, .isRegularFileKey, .fileSizeKey]
        guard let values = try? url.resourceValues(forKeys: keys) else {
            return String(localized: "“\(name)” could not be read.")
        }
        if values.isPackage == true {
            return String(localized: "“\(name)” is a bundle, not a single file — export it (for example as PDF) and attach that.")
        }
        if values.isDirectory == true {
            return String(localized: "Folders can't be attached — use the working-folder button to let Mokun read “\(name)”.")
        }
        if values.isRegularFile != true { return String(localized: "“\(name)” is not a regular file.") }
        if values.fileSize == 0 { return String(localized: "“\(name)” is empty.") }
        return nil
    }

    // MARK: - Presentation helpers (thumbnail vs icon only)

    static func looksLikeImage(_ url: URL) -> Bool {
        UTType(filenameExtension: url.pathExtension)?.conforms(to: .image) == true
    }

    /// Human, per-composer-unique label for pasted bytes ("Pasted image.png",
    /// "Pasted image 2.png", …) instead of a temp-file UUID.
    static func pastedLabel(fileExtension ext: String, isImage: Bool, existingLabels: [String]) -> String {
        uniqueLabel(base: isImage ? String(localized: "Pasted image") : String(localized: "Pasted document"), fileExtension: ext, existingLabels: existingLabels)
    }

    /// `base.ext`, else `base 2.ext`, … — unique among the composer's chips.
    static func uniqueLabel(base: String, fileExtension ext: String, existingLabels: [String]) -> String {
        let suffix = ext.isEmpty ? "" : ".\(ext)"
        var index = 1
        while true {
            let label = index == 1 ? "\(base)\(suffix)" : "\(base) \(index)\(suffix)"
            if !existingLabels.contains(label) { return label }
            index += 1
        }
    }

    /// The one filename → SF Symbol table for attachment chips (composer
    /// strip and sent-message rows). `mediaClass` from the runtime covers
    /// extensions the table does not know.
    static func documentIcon(forPath path: String, mediaClass: String? = nil) -> String {
        let ext = (path as NSString).pathExtension.lowercased()
        switch ext {
        case "pdf": return "doc.richtext.fill"
        case "doc", "docx", "odt", "rtf", "rtfd": return "doc.text.fill"
        case "ppt", "pptx", "odp": return "play.rectangle.fill"
        case "xls", "xlsx", "ods", "csv", "tsv": return "tablecells.fill"
        case "epub": return "book.fill"
        case "md", "markdown": return "text.justify.leading"
        case "txt", "text", "log": return "doc.plaintext.fill"
        case "json", "yaml", "yml", "toml": return "doc.badge.gearshape.fill"
        case "html", "htm", "xml", "svg": return "globe.desk.fill"
        default: break
        }
        switch mediaClass {
        case "tabular": return "tablecells.fill"
        case "archive": return "doc.zipper"
        case "audio": return "waveform"
        case "video": return "film"
        case "image": return "photo"
        default: return "doc.fill"
        }
    }

    // MARK: - Temp files the app itself creates

    /// Writes pasted bytes to an app-owned temp file for `attach`; the caller
    /// deletes it (`removeOwnedTemporaryFile`) once `attach` returns.
    static func writePastedData(_ data: Data, fileExtension ext: String) throws -> URL {
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("mokun-paste-\(UUID().uuidString)")
            .appendingPathExtension(ext.isEmpty ? "bin" : ext)
        try data.write(to: url, options: .atomic)
        return url
    }

    /// Deletes an app-created temp file and its `mokun-drop-*` directory once
    /// that directory is empty.
    static func removeOwnedTemporaryFile(_ url: URL) {
        let fm = FileManager.default
        try? fm.removeItem(at: url)
        let parent = url.deletingLastPathComponent()
        if parent.lastPathComponent.hasPrefix("mokun-drop-"),
           (try? fm.contentsOfDirectory(atPath: parent.path))?.isEmpty == true {
            try? fm.removeItem(at: parent)
        }
    }

    // MARK: - Pasteboard helpers

    private static let legacyFilenamesType = NSPasteboard.PasteboardType("NSFilenamesPboardType")
    private static let publicFileURLType = NSPasteboard.PasteboardType("public.file-url")

    private static let filePromiseQueue: OperationQueue = {
        let queue = OperationQueue()
        queue.qualityOfService = .userInitiated
        return queue
    }()

    /// Image pasteboard types in preference order. PNG/JPEG/WebP/HEIC/GIF
    /// bytes pass through untouched; anything else is re-encoded as PNG.
    private static let preferredImageTypes: [NSPasteboard.PasteboardType] = [
        .png,
        NSPasteboard.PasteboardType("Apple PNG pasteboard type"),
        NSPasteboard.PasteboardType("public.jpeg"),
        NSPasteboard.PasteboardType("public.webp"),
        NSPasteboard.PasteboardType("org.webmproject.webp"),
        NSPasteboard.PasteboardType("public.heic"),
        NSPasteboard.PasteboardType("public.heif"),
        NSPasteboard.PasteboardType("com.compuserve.gif"),
        .tiff,
        NSPasteboard.PasteboardType("NeXT TIFF v4.0 pasteboard type")
    ]

    /// Non-text document payloads a clipboard can carry as raw data.
    private static let documentPasteboardTypes: [NSPasteboard.PasteboardType] = [
        .pdf,
        NSPasteboard.PasteboardType("com.adobe.pdf"),
        NSPasteboard.PasteboardType("Apple PDF pasteboard type"),
        NSPasteboard.PasteboardType("org.openxmlformats.wordprocessingml.document"),
        NSPasteboard.PasteboardType("org.openxmlformats.presentationml.presentation"),
        NSPasteboard.PasteboardType("org.openxmlformats.spreadsheetml.sheet"),
        NSPasteboard.PasteboardType("com.microsoft.word.doc"),
        NSPasteboard.PasteboardType("com.microsoft.powerpoint.ppt"),
        NSPasteboard.PasteboardType("com.microsoft.excel.xls"),
        NSPasteboard.PasteboardType("org.oasis-open.opendocument.text"),
        NSPasteboard.PasteboardType("org.oasis-open.opendocument.presentation"),
        NSPasteboard.PasteboardType("org.oasis-open.opendocument.spreadsheet"),
        NSPasteboard.PasteboardType("org.idpf.epub-container")
    ]

    private static func hasFileURLs(_ pasteboard: NSPasteboard) -> Bool {
        if pasteboard.canReadObject(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) {
            return true
        }
        return pasteboard.types?.contains(legacyFilenamesType) == true
    }

    private static func hasImageData(_ pasteboard: NSPasteboard) -> Bool {
        pasteboard.types?.contains(where: isImagePasteboardType) == true
    }

    private static func hasDocumentData(_ pasteboard: NSPasteboard) -> Bool {
        guard let types = pasteboard.types else { return false }
        return documentPasteboardTypes.contains(where: types.contains)
    }

    private static func isImagePasteboardType(_ type: NSPasteboard.PasteboardType) -> Bool {
        if preferredImageTypes.contains(type) { return true }
        if let uti = UTType(type.rawValue), uti.conforms(to: .image) { return true }
        return false
    }

    private static func preferredImageType(in types: [NSPasteboard.PasteboardType]) -> NSPasteboard.PasteboardType? {
        preferredImageTypes.first(where: types.contains) ?? types.first(where: isImagePasteboardType)
    }

    /// Returns bytes to upload, their extension, and a decoded preview — or
    /// nil when the data is not a decodable image.
    private static func encodePastedImage(
        _ data: Data,
        type: NSPasteboard.PasteboardType
    ) -> (data: Data, ext: String, preview: NSImage)? {
        guard !data.isEmpty, let preview = NSImage(data: data) else { return nil }
        if let ext = passThroughImageExtension(for: type) {
            return (data, ext, preview)
        }
        if let bitmap = NSBitmapImageRep(data: data),
           let png = bitmap.representation(using: .png, properties: [:]) {
            return (png, "png", preview)
        }
        guard let png = pngData(from: preview) else { return nil }
        return (png, "png", preview)
    }

    private static func passThroughImageExtension(for type: NSPasteboard.PasteboardType) -> String? {
        switch type.rawValue.lowercased() {
        case "public.png", "apple png pasteboard type": return "png"
        case "public.jpeg": return "jpg"
        case "public.webp", "org.webmproject.webp": return "webp"
        case "public.heic": return "heic"
        case "public.heif": return "heif"
        case "com.compuserve.gif": return "gif"
        default: return nil
        }
    }

    private static func documentExtension(for type: NSPasteboard.PasteboardType) -> String {
        switch type.rawValue.lowercased() {
        case "com.adobe.pdf", "apple pdf pasteboard type": return "pdf"
        default: return UTType(type.rawValue)?.preferredFilenameExtension ?? "bin"
        }
    }

    private static func fileURLs(from pasteboard: NSPasteboard) -> [URL] {
        var urls: [URL] = []

        if let objects = pasteboard.readObjects(
            forClasses: [NSURL.self],
            options: [.urlReadingFileURLsOnly: true]
        ) {
            for object in objects {
                if let url = object as? URL, url.isFileURL {
                    urls.append(url)
                }
            }
        }

        for type in [NSPasteboard.PasteboardType.fileURL, publicFileURLType] {
            guard let value = pasteboard.string(forType: type),
                  let url = fileURL(fromPasteboardString: value) else { continue }
            urls.append(url)
        }

        // NOTE: promised-file types are deliberately NOT read here. A promise
        // names a file that does not exist until it is received via
        // NSFilePromiseReceiver — treating the metadata as a path produced
        // empty junk attachments.

        if let filenames = pasteboard.propertyList(forType: legacyFilenamesType) as? [String] {
            urls.append(contentsOf: filenames.map { URL(fileURLWithPath: $0) })
        }

        var seen = Set<String>()
        return urls.filter { url in
            let key = url.standardizedFileURL.path
            guard !seen.contains(key) else { return false }
            seen.insert(key)
            return true
        }
    }

    private static func fileURL(fromPasteboardString value: String) -> URL? {
        if let url = URL(string: value), url.isFileURL {
            return url
        }
        guard value.hasPrefix("/") else { return nil }
        return URL(fileURLWithPath: value)
    }

    private static func pngData(from image: NSImage) -> Data? {
        if let tiff = image.tiffRepresentation,
           let bitmap = NSBitmapImageRep(data: tiff),
           let png = bitmap.representation(using: .png, properties: [:]) {
            return png
        }
        guard let cgImage = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
            return nil
        }
        let bitmap = NSBitmapImageRep(cgImage: cgImage)
        return bitmap.representation(using: .png, properties: [:])
    }

    private static func pasteboardPlainText(_ pasteboard: NSPasteboard) -> String? {
        let types: [NSPasteboard.PasteboardType] = [
            .string,
            NSPasteboard.PasteboardType("NSStringPboardType")
        ]
        for type in types {
            guard let value = pasteboard.string(forType: type)?
                .trimmingCharacters(in: .whitespacesAndNewlines),
                  !value.isEmpty else { continue }
            return value
        }
        return nil
    }
}
