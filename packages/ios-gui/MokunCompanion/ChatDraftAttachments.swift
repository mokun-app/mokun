import Foundation
import UniformTypeIdentifiers

/// A file picked in a draft chat: held on the phone until the first send has created the chat on the Mac.
struct DraftAttachment: Identifiable, Equatable {
    let id = UUID().uuidString
    let filename: String
    let data: Data
    /// The Mac's attachment id once uploaded, kept so a retried send does not upload twice.
    var uploadedId: String?

    /// The chip the composer shows, identical to an open chat's.
    var summary: AttachmentSummary {
        let isImage = UTType(filenameExtension: (filename as NSString).pathExtension)?.conforms(to: .image) == true
        return AttachmentSummary(id: id, kind: isImage ? "image" : nil, label: filename, bytes: data.count)
    }
}

enum DraftAttachmentUpload {
    /// Forget the uploads the Mac says it no longer has, so the next send uploads them again.
    static func clearingUploads(_ list: [DraftAttachment], missing: [String]) -> [DraftAttachment] {
        let gone = Set(missing)
        return list.map { item in
            var copy = item
            if let uploaded = item.uploadedId, gone.contains(uploaded) { copy.uploadedId = nil }
            return copy
        }
    }
}
