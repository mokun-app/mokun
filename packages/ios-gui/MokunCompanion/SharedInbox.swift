import MokunGUIKit
import Foundation

/// What the Share Extension handed over (`mokun-companion://share`), waiting to be dropped into a new
/// chat: text for the composer and the files of its batch for the attachment row.
struct PendingShare: Equatable {
    let text: String
    /// The batch folder in the app group's container; the chat deletes it once the files are attached.
    var batchFolder: URL? = nil

    init(text: String, batch: String? = nil, inbox: URL? = SharedFileHandover.inbox()) {
        self.text = text
        batchFolder = batch.flatMap { id in inbox.flatMap { SharedFileHandover.batchFolder(id: id, in: $0) } }
    }

    var files: [URL] { batchFolder.map { SharedFileHandover.files(in: $0) } ?? [] }

    /// Removes the batch's files without attaching them.
    func discard() {
        if let batchFolder { try? FileManager.default.removeItem(at: batchFolder) }
    }
}
